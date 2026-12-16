using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.Extensions.Options;

namespace RoshShaket.Api.Security;

/// <summary>
/// Issues the same access/refresh pair as <see cref="TypedResults.SignIn"/>, but returns the strings
/// so a rotated refresh token can be replayed to a second tab during the grace window.
/// Ticket scheme names match <c>BearerTokenHandler</c> in ASP.NET Core 8.
/// </summary>
public static class BearerTokenIssuer
{
    public static AccessTokenResponse Issue(HttpContext http, ClaimsPrincipal user)
    {
        var options = http.RequestServices
            .GetRequiredService<IOptionsMonitor<BearerTokenOptions>>()
            .Get(BearerTokenDefaults.AuthenticationScheme);
        var utcNow = (options.TimeProvider ?? TimeProvider.System).GetUtcNow();

        var accessTicket = new AuthenticationTicket(
            user,
            new AuthenticationProperties { ExpiresUtc = utcNow + options.BearerTokenExpiration },
            $"{BearerTokenDefaults.AuthenticationScheme}:AccessToken");
        var refreshTicket = new AuthenticationTicket(
            user,
            new AuthenticationProperties { ExpiresUtc = utcNow + options.RefreshTokenExpiration },
            $"{BearerTokenDefaults.AuthenticationScheme}:RefreshToken");

        return new AccessTokenResponse
        {
            AccessToken = options.BearerTokenProtector.Protect(accessTicket),
            ExpiresIn = (long)options.BearerTokenExpiration.TotalSeconds,
            RefreshToken = options.RefreshTokenProtector.Protect(refreshTicket)
        };
    }
}
