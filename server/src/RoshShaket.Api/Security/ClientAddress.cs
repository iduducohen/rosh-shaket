using System.Net;

namespace RoshShaket.Api.Security;

/// <summary>Rate-limit partition key. Forwarded-headers middleware has already replaced the proxy address when the peer is trusted.</summary>
public static class ClientAddress
{
    public static string RateLimitKey(HttpContext http)
    {
        var ip = http.Connection.RemoteIpAddress;
        if (ip is null) return "unknown";
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        return ip.ToString();
    }
}
