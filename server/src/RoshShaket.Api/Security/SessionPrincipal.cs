using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.BearerToken;
using RoshShaket.Application.Auth;

namespace RoshShaket.Api.Security;

/// <summary>Puts a per-login session id on the bearer identity so a stolen refresh token can revoke the whole chain.</summary>
public static class SessionPrincipal
{
    public const string SessionIdClaim = "session_id";

    public static ClaimsPrincipal ForSignIn(AppUser user, AuthProvider provider)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new("provider", provider.ToString()),
            new(SessionIdClaim, NewSessionId())
        };
        if (user.Email is not null) claims.Add(new Claim(ClaimTypes.Email, user.Email));
        if (user.Name is not null) claims.Add(new Claim(ClaimTypes.Name, user.Name));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, BearerTokenDefaults.AuthenticationScheme));
    }

    /// <summary>Keeps the session id across refresh. Tokens issued before this claim existed start a new one.</summary>
    public static ClaimsPrincipal EnsureSession(ClaimsPrincipal principal)
    {
        if (SessionId(principal) is not null) return principal;
        var authType = principal.Identity?.AuthenticationType ?? BearerTokenDefaults.AuthenticationScheme;
        var identity = new ClaimsIdentity(principal.Claims, authType);
        identity.AddClaim(new Claim(SessionIdClaim, NewSessionId()));
        return new ClaimsPrincipal(identity);
    }

    public static string? SessionId(ClaimsPrincipal principal)
    {
        var value = principal.FindFirst(SessionIdClaim)?.Value;
        return IsSessionId(value) ? value : null;
    }

    public static bool IsSessionId(string? value) =>
        !string.IsNullOrEmpty(value) && value.Length is >= 16 and <= 64 && value.All(char.IsAsciiLetterOrDigit);

    private static string NewSessionId() => Guid.NewGuid().ToString("N");
}
