using RoshShaket.Application.Auth;

namespace RoshShaket.Api.Security;

/// <summary>
/// Access tokens are self-contained, so logout and refresh-token reuse cannot reach them unless
/// each authenticated request checks the session id baked into the token.
/// </summary>
public sealed class SessionRevocationMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, IRefreshTokenDenylist denylist)
    {
        var sessionId = SessionPrincipal.SessionId(context.User);
        if (sessionId is not null && await denylist.IsSessionRevokedAsync(sessionId, context.RequestAborted))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            context.Response.Headers.Append("WWW-Authenticate", "Bearer");
            return;
        }
        await next(context);
    }
}
