namespace RoshShaket.Api.Security;

/// <summary>
/// Lifetimes for the API's own bearer session. Access tokens stay short so a stolen one dies quickly.
/// Refresh tokens still last long enough to stay signed in, but each use replaces them.
/// </summary>
public sealed class SessionSecurityOptions
{
    public const string Section = "Authentication:Session";

    /// <summary>Access token lifetime in minutes. Values outside 5–60 are clamped.</summary>
    public int AccessTokenMinutes { get; set; } = 15;

    /// <summary>Refresh token lifetime in days. Values outside 1–30 are clamped (never longer than the previous 30-day token).</summary>
    public int RefreshTokenDays { get; set; } = 30;

    /// <summary>
    /// How long a just-rotated refresh token may be presented again, so another tab of the same browser
    /// gets the successor instead of being treated as theft. 0 disables the grace window.
    /// </summary>
    public int RefreshReuseGraceSeconds { get; set; } = 60;

    public TimeSpan AccessTokenLifetime =>
        TimeSpan.FromMinutes(Math.Clamp(AccessTokenMinutes <= 0 ? 15 : AccessTokenMinutes, 5, 60));

    public TimeSpan RefreshTokenLifetime =>
        TimeSpan.FromDays(Math.Clamp(RefreshTokenDays <= 0 ? 30 : RefreshTokenDays, 1, 30));

    public TimeSpan RefreshReuseGrace =>
        TimeSpan.FromSeconds(Math.Clamp(RefreshReuseGraceSeconds, 0, 300));
}
