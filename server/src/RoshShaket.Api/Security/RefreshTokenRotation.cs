using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.Extensions.Options;
using RoshShaket.Application.Auth;

namespace RoshShaket.Api.Security;

/// <summary>
/// Exchanges a refresh token for a new pair and remembers the old one.
/// A second presentation inside the grace window returns the same successor (another browser tab).
/// A later presentation revokes the whole session, so a stolen token cannot outlive the real client.
/// </summary>
public static class RefreshTokenRotation
{
    private static readonly ConcurrentDictionary<string, SemaphoreSlim> Gates = new();

    public static async Task<IResult> Refresh(
        string? refreshToken,
        HttpContext http,
        IOptionsMonitor<BearerTokenOptions> options,
        IRefreshTokenDenylist denylist,
        SessionSecurityOptions session,
        ILogger logger,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
            return Results.Unauthorized();

        var protector = options.Get(BearerTokenDefaults.AuthenticationScheme).RefreshTokenProtector;
        var ticket = protector.Unprotect(refreshToken);
        if (ticket?.Properties.ExpiresUtc is not { } expires || DateTimeOffset.UtcNow >= expires)
            return Results.Unauthorized();

        var presentedSession = SessionPrincipal.SessionId(ticket.Principal);
        if (presentedSession is not null && await denylist.IsSessionRevokedAsync(presentedSession, ct))
            return Results.Unauthorized();
        if (await denylist.IsRevokedAsync(refreshToken, ct))
            return Results.Unauthorized();

        var gate = Gates.GetOrAdd(Hash(refreshToken), _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(ct);
        try
        {
            // Re-check after the lock: a concurrent request may have rotated this token while we waited.
            if (presentedSession is not null && await denylist.IsSessionRevokedAsync(presentedSession, ct))
                return Results.Unauthorized();

            var use = await denylist.GetUseAsync(refreshToken, ct);
            if (use is not null)
                return await ReplayOrRevoke(refreshToken, use, denylist, session, logger, ct);

            var principal = SessionPrincipal.EnsureSession(ticket.Principal);
            var issued = BearerTokenIssuer.Issue(http, principal);
            var remaining = expires - DateTimeOffset.UtcNow;
            if (remaining < TimeSpan.FromSeconds(1)) remaining = TimeSpan.FromSeconds(1);

            await denylist.RememberUseAsync(refreshToken, new RefreshUse
            {
                SessionId = SessionPrincipal.SessionId(principal),
                RotatedAt = DateTimeOffset.UtcNow
            }, remaining, ct);

            var grace = session.RefreshReuseGrace;
            if (grace > TimeSpan.Zero)
            {
                if (grace > remaining) grace = remaining;
                await denylist.RememberReplayAsync(refreshToken, new RefreshReplay
                {
                    AccessToken = issued.AccessToken,
                    RefreshToken = issued.RefreshToken,
                    ExpiresIn = issued.ExpiresIn
                }, grace, ct);
            }

            logger.LogInformation("auth_refresh");
            return Results.Json(issued);
        }
        finally
        {
            gate.Release();
        }
    }

    public static async Task Logout(
        string? refreshToken,
        IOptionsMonitor<BearerTokenOptions> options,
        IRefreshTokenDenylist denylist,
        SessionSecurityOptions session,
        ILogger logger,
        CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(refreshToken))
        {
            var protector = options.Get(BearerTokenDefaults.AuthenticationScheme).RefreshTokenProtector;
            var ticket = protector.Unprotect(refreshToken);
            var sid = ticket?.Principal is { } principal ? SessionPrincipal.SessionId(principal) : null;
            // A rotated successor carries a fresh lifetime, so the session deny outlives the token we were handed.
            if (sid is not null)
                await denylist.RevokeSessionAsync(sid, session.RefreshTokenLifetime, ct);

            var ttl = ticket?.Properties.ExpiresUtc is { } expires
                ? expires - DateTimeOffset.UtcNow
                : session.RefreshTokenLifetime;
            if (ttl > TimeSpan.Zero)
                await denylist.RevokeAsync(refreshToken, ttl, ct);
        }

        logger.LogInformation("auth_logout");
    }

    private static async Task<IResult> ReplayOrRevoke(
        string refreshToken,
        RefreshUse use,
        IRefreshTokenDenylist denylist,
        SessionSecurityOptions session,
        ILogger logger,
        CancellationToken ct)
    {
        var age = DateTimeOffset.UtcNow - use.RotatedAt;
        var replay = await denylist.GetReplayAsync(refreshToken, ct);
        if (replay is not null && age <= session.RefreshReuseGrace && !string.IsNullOrEmpty(replay.RefreshToken))
        {
            logger.LogInformation("auth_refresh_replay");
            return Results.Json(new AccessTokenResponse
            {
                AccessToken = replay.AccessToken,
                ExpiresIn = replay.ExpiresIn,
                RefreshToken = replay.RefreshToken
            });
        }

        if (SessionPrincipal.IsSessionId(use.SessionId))
            await denylist.RevokeSessionAsync(use.SessionId!, session.RefreshTokenLifetime, ct);
        logger.LogWarning("auth_refresh_reuse");
        return Results.Unauthorized();
    }

    private static string Hash(string refreshToken) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(refreshToken)));
}
