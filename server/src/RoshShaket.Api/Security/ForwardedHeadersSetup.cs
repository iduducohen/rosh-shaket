using System.Net;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using IPNetwork = Microsoft.AspNetCore.HttpOverrides.IPNetwork;

namespace RoshShaket.Api.Security;

/// <summary>
/// Trusts X-Forwarded-For / X-Forwarded-Proto only from loopback (local dev, tests) plus proxies
/// listed in configuration. A client that connects directly cannot pick its own rate-limit key.
/// </summary>
public static class ForwardedHeadersSetup
{
    public static void Apply(ForwardedHeadersOptions options, IConfiguration config)
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        var limit = config.GetValue<int?>("ForwardedHeaders:ForwardLimit");
        if (limit is >= 1)
            options.ForwardLimit = limit;

        var trustLoopback = config.GetValue("ForwardedHeaders:TrustLoopback", true);
        if (!trustLoopback)
        {
            options.KnownNetworks.Clear();
            options.KnownProxies.Clear();
        }

        var proxies = AddProxies(options, config);
        var networks = AddNetworks(options, config);

        var env = config["ASPNETCORE_ENVIRONMENT"];
        if (proxies == 0 && networks == 0 && string.Equals(env, "Production", StringComparison.OrdinalIgnoreCase))
        {
            Console.WriteLine(
                "ForwardedHeaders: WARNING — no KnownProxies or KnownNetworks configured. " +
                "Behind a reverse proxy every client shares one rate-limit bucket until you set " +
                "ForwardedHeaders__KnownProxies or ForwardedHeaders__KnownNetworks.");
        }
        else
        {
            Console.WriteLine(
                $"ForwardedHeaders: trusting {(trustLoopback ? "loopback and " : "")}{proxies} configured proxies and {networks} configured networks.");
        }
    }

    private static int AddProxies(ForwardedHeadersOptions options, IConfiguration config)
    {
        var added = 0;
        foreach (var text in ReadList(config, "ForwardedHeaders:KnownProxies"))
        {
            if (!IPAddress.TryParse(text, out var ip))
            {
                Console.WriteLine($"ForwardedHeaders: ignoring invalid proxy '{text}'.");
                continue;
            }
            if (!options.KnownProxies.Contains(ip))
                options.KnownProxies.Add(ip);
            added++;
        }
        return added;
    }

    private static int AddNetworks(ForwardedHeadersOptions options, IConfiguration config)
    {
        var added = 0;
        foreach (var text in ReadList(config, "ForwardedHeaders:KnownNetworks"))
        {
            if (!IPNetwork.TryParse(text, out var network))
            {
                Console.WriteLine($"ForwardedHeaders: ignoring invalid network '{text}'.");
                continue;
            }
            options.KnownNetworks.Add(network);
            added++;
        }
        return added;
    }

    private static IEnumerable<string> ReadList(IConfiguration config, string key)
    {
        var section = config.GetSection(key);
        foreach (var child in section.GetChildren())
        {
            if (!string.IsNullOrWhiteSpace(child.Value))
                yield return child.Value.Trim();
        }
    }
}
