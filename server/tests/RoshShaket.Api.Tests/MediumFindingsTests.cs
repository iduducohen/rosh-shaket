using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using RoshShaket.Api.Contracts;
using RoshShaket.Api.Endpoints;
using RoshShaket.Api.Json;
using RoshShaket.Api.Security;
using Xunit;

namespace RoshShaket.Api.Tests;

public sealed class CorsOriginPolicyTests
{
    private static readonly string[] Origins =
    [
        "http://localhost:5051",
        "http://127.0.0.1:5051",
        "http://localhost:4200",
        "capacitor://localhost",
        "http://localhost",
        "https://localhost",
        "https://rosh-shaket-ten.vercel.app",
        "https://*.vercel.app"
    ];

    private static readonly string[] Patterns =
    [
        "https://rosh-shaket-git-*-katani.vercel.app",
        "https://rosh-shaket-*-katani.vercel.app"
    ];

    [Theory]
    [InlineData("https://rosh-shaket-ten.vercel.app")]
    [InlineData("HTTPS://Rosh-Shaket-Ten.vercel.app")]
    [InlineData("http://localhost:5051")]
    [InlineData("http://127.0.0.1:5051")]
    [InlineData("http://localhost:4200")]
    [InlineData("capacitor://localhost")]
    [InlineData("http://localhost")]
    [InlineData("https://localhost")]
    [InlineData("https://rosh-shaket-git-feature-simplified-review-flow-katani.vercel.app")]
    [InlineData("https://ROSH-SHAKET-GIT-Main-KATANI.vercel.app")]
    [InlineData("https://rosh-shaket-abc123def-katani.vercel.app")]
    [InlineData("https://rosh-shaket-ten-git-my-branch-katani.vercel.app")]
    public void Own_origins_and_preview_hosts_are_allowed(string origin) =>
        CorsOriginPolicy.IsAllowed(origin, Origins, Patterns).Should().BeTrue();

    [Theory]
    [InlineData("https://evil.vercel.app")]
    [InlineData("https://rosh-shaket.vercel.app")]
    [InlineData("https://not-rosh-shaket-git-x-katani.vercel.app")]
    [InlineData("https://rosh-shaket-git-x-other.vercel.app")]
    [InlineData("https://rosh-shaket-git-x.katani.vercel.app")]
    [InlineData("https://rosh-shaket-git-x-katani.vercel.app.attacker.com")]
    [InlineData("http://rosh-shaket-git-x-katani.vercel.app")]
    [InlineData("https://localhost:5051")]
    [InlineData("http://localhost:9999")]
    [InlineData("https://user@rosh-shaket-ten.vercel.app")]
    [InlineData("https://rosh-shaket-ten.vercel.app/app")]
    [InlineData("")]
    [InlineData(null)]
    public void Other_origins_are_refused(string? origin) =>
        CorsOriginPolicy.IsAllowed(origin, Origins, Patterns).Should().BeFalse();

    [Fact]
    public void A_wildcard_left_in_the_exact_list_does_not_allow_every_vercel_app() =>
        CorsOriginPolicy.IsAllowed("https://evil.vercel.app", ["https://*.vercel.app"], []).Should().BeFalse();
}

public sealed class RequiredJsonMemberTests
{
    private static JsonSerializerOptions Options()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        options.Converters.Add(new JsonStringEnumConverter());
        options.TypeInfoResolver = new DefaultJsonTypeInfoResolver { Modifiers = { RequiredJsonMembers.Apply } };
        return options;
    }

    [Fact]
    public void An_empty_object_cannot_bind_a_calculation()
    {
        var act = () => JsonSerializer.Deserialize<CalculateRequest>("{}", Options());
        act.Should().Throw<JsonException>();
    }

    [Fact]
    public void A_profile_with_omitted_optional_fields_still_binds()
    {
        const string json = """
            {"profile":{"startDate":"2021-03-01","endDate":"2026-09-28","monthlySalary":16500,"jobPercent":100,"workDaysPerWeek":5,"vacationBalanceDays":9,"recuperationDaysPaidLastYear":0,"section14":"Partial6","hasStudyFund":true},"reason":"Fired"}
            """;
        var dto = JsonSerializer.Deserialize<CalculateRequest>(json, Options());
        dto!.Profile.MonthlySalary.Should().Be(16500m);
        dto.Reason.Should().Be(RoshShaket.Domain.ExitReason.Fired);
        dto.FromPayslip.Should().BeFalse();
    }

    [Fact]
    public void A_nullable_member_may_be_omitted()
    {
        var dto = JsonSerializer.Deserialize<LogoutRequest>("{}", Options());
        dto!.RefreshToken.Should().BeNull();
    }
}

public sealed class MediumFindingsTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Theory]
    [InlineData("https://evil.vercel.app", false)]
    [InlineData("https://rosh-shaket-ten.vercel.app", true)]
    [InlineData("https://rosh-shaket-git-my-branch-katani.vercel.app", true)]
    [InlineData("http://localhost:5051", true)]
    [InlineData("capacitor://localhost", true)]
    [InlineData("https://localhost", true)]
    public async Task The_api_reflects_only_configured_origins(string origin, bool allowed)
    {
        using var client = factory.CreateClient();
        var get = new HttpRequestMessage(HttpMethod.Get, "/health");
        get.Headers.TryAddWithoutValidation("Origin", origin);
        var got = await client.SendAsync(get);
        AssertOrigin(got, origin, allowed);

        var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/calculations");
        preflight.Headers.TryAddWithoutValidation("Origin", origin);
        preflight.Headers.TryAddWithoutValidation("Access-Control-Request-Method", "POST");
        AssertOrigin(await client.SendAsync(preflight), origin, allowed);
    }

    [Fact]
    public async Task Swagger_stays_off_unless_development_or_explicitly_enabled()
    {
        using var client = factory.CreateClient();
        (await client.GetAsync("/swagger/index.html")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await client.GetAsync("/swagger/v1/swagger.json")).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task An_empty_calculation_body_is_a_validation_problem()
    {
        using var client = factory.CreateClient();
        await AssertProblem(await client.SendAsync(Post("/api/calculations", null)), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/calculations", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/calculations", "{}")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/calculations", "null")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/calculations", "{")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/calculations/compare", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/reports", "{}")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
    }

    [Fact]
    public async Task A_structurally_valid_calculation_with_bad_dates_keeps_the_field_errors()
    {
        const string json = """
            {"profile":{"startDate":"2024-01-01","endDate":"2020-01-01","monthlySalary":10000,"jobPercent":100,"workDaysPerWeek":5,"vacationBalanceDays":0,"recuperationDaysPaidLastYear":0,"section14":"None","hasStudyFund":false},"reason":"Fired"}
            """;
        using var client = factory.CreateClient();
        var body = await AssertProblem(await client.SendAsync(Post("/api/calculations", json)), HttpStatusCode.BadRequest, "נתונים לא תקינים");
        body.GetProperty("errors").GetProperty("endDate").GetString().Should().NotBeNullOrWhiteSpace();
    }

    [Fact]
    public async Task Other_endpoints_reject_a_missing_body_and_still_accept_a_valid_one()
    {
        using var client = factory.CreateClient();

        await AssertProblem(await client.SendAsync(Post("/api/reviews", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/reviews", "{}")), HttpStatusCode.BadRequest, "נתונים לא תקינים");
        (await client.PostAsJsonAsync("/api/reviews", new { systemRating = 5, experienceRating = 4, text = "ok" })).StatusCode
            .Should().Be(HttpStatusCode.Accepted);

        await AssertProblem(await client.SendAsync(Post("/api/help-requests", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await client.SendAsync(Post("/api/auth/email/start", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        (await client.PostAsJsonAsync("/api/auth/email/start", new { email = "medium-findings@example.com" })).StatusCode
            .Should().Be(HttpStatusCode.NoContent);

        await AssertProblem(await client.SendAsync(Post("/api/employment-review/analyze", "{}")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        (await client.PostAsJsonAsync("/api/employment-review/analyze", new { workspaceId = Guid.NewGuid(), months = Array.Empty<object>() }))
            .StatusCode.Should().Be(HttpStatusCode.OK);

        (await client.SendAsync(Post("/api/auth/logout", ""))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await client.PostAsJsonAsync("/api/auth/logout", new { refreshToken = (string?)null })).StatusCode.Should().Be(HttpStatusCode.NoContent);

        // A JSON body posted to the file endpoint is the wrong media type, not a server error.
        (await client.SendAsync(Post("/api/payslips/extract", ""))).StatusCode.Should().Be(HttpStatusCode.UnsupportedMediaType);

        // Authorization runs before the body is read, so an anonymous caller still gets 401.
        (await client.PostAsync("/api/workspaces", new StringContent("", Encoding.UTF8, "application/json"))).StatusCode
            .Should().Be(HttpStatusCode.Unauthorized);

        var signedIn = await SignIn("medium-workspace@example.com");
        await AssertProblem(await signedIn.SendAsync(Post("/api/workspaces", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        await AssertProblem(await signedIn.SendAsync(Post("/api/pdf-passwords", "")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
        (await signedIn.PostAsJsonAsync("/api/pdf-passwords", new { password = "secret" })).StatusCode
            .Should().Be(HttpStatusCode.NoContent);
        await AssertProblem(await signedIn.SendAsync(Post("/api/billing/checkout", "{}")), HttpStatusCode.BadRequest, "בקשה לא תקינה");
    }

    private async Task<HttpClient> SignIn(string email)
    {
        var client = factory.CreateClient();
        (await client.PostAsJsonAsync("/api/auth/email/start", new { email })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        var verify = await client.PostAsJsonAsync("/api/auth/email/verify", new { email, code = factory.Email.Codes[email] });
        verify.EnsureSuccessStatusCode();
        var json = await verify.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", json.GetProperty("accessToken").GetString());
        return client;
    }

    private static void AssertOrigin(HttpResponseMessage response, string origin, bool allowed)
    {
        if (!allowed)
        {
            response.Headers.Contains("Access-Control-Allow-Origin").Should().BeFalse();
            return;
        }
        response.Headers.GetValues("Access-Control-Allow-Origin").Should().ContainSingle().Which.Should().Be(origin);
    }

    private static HttpRequestMessage Post(string path, string? json)
    {
        var message = new HttpRequestMessage(HttpMethod.Post, path);
        if (json is null)
            return message;
        message.Content = new StringContent(json, Encoding.UTF8, "application/json");
        return message;
    }

    private static async Task<JsonElement> AssertProblem(HttpResponseMessage response, HttpStatusCode status, string title)
    {
        response.StatusCode.Should().Be(status);
        response.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");
        response.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        response.Headers.GetValues("Content-Security-Policy").Single().Should().Contain("default-src 'none'");
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        body.GetProperty("status").GetInt32().Should().Be((int)status);
        body.GetProperty("title").GetString().Should().Be(title);
        return body;
    }
}

public sealed class SwaggerExposureTests(DevelopmentApiFactory development, SwaggerDisabledApiFactory disabled, ProductionLikeApiFactory production)
    : IClassFixture<DevelopmentApiFactory>, IClassFixture<SwaggerDisabledApiFactory>, IClassFixture<ProductionLikeApiFactory>
{
    [Fact]
    public async Task Development_serves_swagger_and_production_does_not()
    {
        using var dev = development.CreateClient();
        (await dev.GetAsync("/swagger/index.html")).StatusCode.Should().Be(HttpStatusCode.OK);
        (await dev.GetAsync("/swagger/v1/swagger.json")).StatusCode.Should().Be(HttpStatusCode.OK);

        using var off = disabled.CreateClient();
        (await off.GetAsync("/swagger/index.html")).StatusCode.Should().Be(HttpStatusCode.NotFound);

        using var prod = production.CreateClient();
        (await prod.GetAsync("/swagger/index.html")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        var health = await prod.GetAsync("/health");
        health.Headers.GetValues("Strict-Transport-Security").Single().Should().Contain("max-age=15552000");
        health.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
    }
}

public sealed class DevelopmentApiFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseEnvironment("Development");
    }
}

public sealed class SwaggerDisabledApiFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseEnvironment("Development");
        builder.UseSetting("Swagger:Enabled", "false");
    }
}

public sealed class ProductionLikeApiFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseEnvironment("Production");
    }
}
