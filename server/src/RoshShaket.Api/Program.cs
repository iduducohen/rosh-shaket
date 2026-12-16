using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using RoshShaket.Api.Catalog;
using RoshShaket.Api.Composition;
using RoshShaket.Api.Endpoints;
using RoshShaket.Api.Errors;
using RoshShaket.Api.Json;
using RoshShaket.Api.Security;
using RoshShaket.Application.Abstractions;
using RoshShaket.Infrastructure;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(o => o.AddServerHeader = false);

// Configure simple, structured console logging. Uses built-in providers only so restore doesn't add packages.
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => { o.IncludeScopes = true; o.TimestampFormat = "yyyy-MM-dd HH:mm:ss "; });

builder.Services
    .AddApplication()
    .AddInfrastructure(builder.Configuration);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    // A fresh resolver: the web defaults share one resolver, and it freezes once any host has used it.
    // Missing required members then throw while the body is read, before the handler runs.
    o.SerializerOptions.TypeInfoResolver = new DefaultJsonTypeInfoResolver
    {
        Modifiers = { RequiredJsonMembers.Apply }
    };
});
// Binding failures (empty body, invalid JSON, wrong content type) throw, so the exception
// handler can answer with the same ProblemDetails shape as the rest of the API.
builder.Services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddHealthChecks();

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSingleton<IPartnerCatalog>(sp =>
    new JsonPartnerCatalog(Path.Combine(builder.Environment.ContentRootPath, "partners.json"),
        sp.GetRequiredService<ILogger<JsonPartnerCatalog>>()));

// Sign-in: the API issues its own bearer tokens after verifying the provider.
// Access tokens are short. Refresh tokens last longer but rotate on every use (see RefreshTokenRotation).
var session = new SessionSecurityOptions();
builder.Configuration.GetSection(SessionSecurityOptions.Section).Bind(session);
builder.Services.Configure<SessionSecurityOptions>(builder.Configuration.GetSection(SessionSecurityOptions.Section));
builder.Services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme)
    .AddBearerToken(o =>
    {
        o.BearerTokenExpiration = session.AccessTokenLifetime;
        o.RefreshTokenExpiration = session.RefreshTokenLifetime;
    });
builder.Services.AddAuthorization();
// BearerToken payloads are protected by ASP.NET Data Protection.
// Keys MUST outlive the container: on Railway every deploy replaces the filesystem,
// so we store the key ring in Postgres (same DB as users). Optional KeysPath is a local/dev fallback only.
var dpBuilder = builder.Services.AddDataProtection().SetApplicationName("rosh-shaket");
var postgres = builder.Configuration.GetConnectionString("Postgres");
if (!string.IsNullOrWhiteSpace(postgres))
{
    dpBuilder.PersistKeysToDbContext<RoshShaket.Infrastructure.Postgres.RightsDbContext>();
    builder.Logging.AddFilter("Microsoft.AspNetCore.DataProtection", LogLevel.Information);
    Console.WriteLine("DataProtection: persisting keys to Postgres (data_protection_keys).");
}
else
{
    var keysPath = builder.Configuration["DataProtection:KeysPath"];
    var dir = string.IsNullOrWhiteSpace(keysPath)
        ? Path.Combine(Path.GetTempPath(), "rosh-shaket-dp-keys")
        : keysPath;
    dpBuilder.PersistKeysToFileSystem(new DirectoryInfo(dir));
    Console.WriteLine($"DataProtection: WARNING — no ConnectionStrings:Postgres; keys at {dir} (ephemeral on Railway).");
}

var cors = new CorsSettings();
builder.Configuration.GetSection(CorsSettings.Section).Bind(cors);
var wildcardOrigins = cors.Origins.Where(o => o.Contains('*')).ToArray();
if (wildcardOrigins.Length > 0)
    Console.WriteLine($"CORS: ignoring wildcard Cors:Origins entries ({string.Join(", ", wildcardOrigins)}). Use Cors:OriginPatterns for this project's preview hosts.");
builder.Services.AddCors(o => o.AddPolicy("app", p => p
    .SetIsOriginAllowed(origin => CorsOriginPolicy.IsAllowed(origin, cors.Origins, cors.OriginPatterns))
    .AllowAnyHeader()
    .AllowAnyMethod()));

// Loopback is trusted so local dev and tests see X-Forwarded-For. Any other proxy must be configured.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
    ForwardedHeadersSetup.Apply(options, builder.Configuration));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // The quick check is free but each read costs real AI money: a small burst, then a slow refill per IP.
    var quickBurst = builder.Configuration.GetValue("Billing:QuickCheckBurst", 10);
    var quickPerHour = builder.Configuration.GetValue("Billing:QuickCheckPerHour", 4);
    o.AddPolicy(PayslipEndpoints.RateLimitPolicy, ctx => RateLimitPartition.GetTokenBucketLimiter(
        ClientAddress.RateLimitKey(ctx),
        _ => new TokenBucketRateLimiterOptions
        {
            TokenLimit = quickBurst,
            TokensPerPeriod = 1,
            ReplenishmentPeriod = TimeSpan.FromMinutes(60.0 / Math.Max(1, quickPerHour)),
            QueueLimit = 0
        }));
    o.AddPolicy(DocumentVerifyEndpoints.RateLimitPolicy, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ClientAddress.RateLimitKey(ctx),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy(AuthEndpoints.RateLimitPolicy, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ClientAddress.RateLimitKey(ctx),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy(AuthEndpoints.EmailStartRateLimitPolicy, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ClientAddress.RateLimitKey(ctx),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy(HelpEndpoints.RateLimitPolicy, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ClientAddress.RateLimitKey(ctx),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy(ReviewEndpoints.RateLimitPolicy, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ClientAddress.RateLimitKey(ctx),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1) }));
});

var app = builder.Build();

// Before anything that reads the client address (rate limits, logs).
app.UseForwardedHeaders();
app.UseMiddleware<SecurityHeadersMiddleware>();
// CorrelationId must be very early so logs and exception handlers can include it
app.UseMiddleware<RoshShaket.Api.Middleware.CorrelationIdMiddleware>();
// Request logging records timing and surface-level errors
app.UseMiddleware<RoshShaket.Api.Middleware.RequestLoggingMiddleware>();

app.UseExceptionHandler();
app.UseCors("app");
app.UseAuthentication();
app.UseMiddleware<SessionRevocationMiddleware>();
app.UseAuthorization();
app.UseRateLimiter();

// Off in Production unless Swagger:Enabled is set. On in Development when the key is absent.
var swaggerEnabled = builder.Configuration.GetValue<bool?>("Swagger:Enabled") ?? app.Environment.IsDevelopment();
if (swaggerEnabled)
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.MapHealthChecks("/health");
app.MapCalculationEndpoints();
app.MapReportEndpoints();
app.MapWorkspaceEndpoints();
app.MapPayslipEndpoints();
app.MapDocumentVerifyEndpoints();
app.MapContentEndpoints();
app.MapReminderEndpoints();
app.MapAuthEndpoints();
app.MapHelpEndpoints();
app.MapReviewEndpoints();
app.MapEmploymentReviewEndpoints();
app.MapBillingEndpoints();
app.MapPdfPasswordEndpoints();
app.MapPartnerReviewEndpoints();

// End-to-end tests run the API in memory with fake stores and skip the real databases.
if (app.Configuration.GetValue("Database:InitializeOnStartup", true))
    await app.Services.InitializeDatabasesAsync();
app.Run();

public partial class Program;
