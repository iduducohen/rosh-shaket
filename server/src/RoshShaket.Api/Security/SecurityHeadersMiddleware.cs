using Microsoft.Extensions.Hosting;

namespace RoshShaket.Api.Security;

/// <summary>
/// Baseline headers for the JSON API. The browser app is on another origin, so its CSP lives with the
/// static host; this policy only stops the API itself being framed or sniffed.
/// </summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next, IHostEnvironment env)
{
    public const string ApiContentSecurityPolicy =
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;
            headers["X-Content-Type-Options"] = "nosniff";
            headers["X-Frame-Options"] = "DENY";
            headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
            headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
            headers["X-Permitted-Cross-Domain-Policies"] = "none";
            // The browser app is on another site, so the API must stay readable cross-origin.
            headers["Cross-Origin-Resource-Policy"] = "cross-origin";
            headers["X-XSS-Protection"] = "0";
            // Swagger UI is a same-origin HTML page with its own scripts. A locked CSP would blank it.
            if (!context.Request.Path.StartsWithSegments("/swagger"))
                headers["Content-Security-Policy"] = ApiContentSecurityPolicy;
            if (!env.IsDevelopment() && !env.IsEnvironment("Testing"))
                headers["Strict-Transport-Security"] = "max-age=15552000; includeSubDomains";
            return Task.CompletedTask;
        });
        return next(context);
    }
}
