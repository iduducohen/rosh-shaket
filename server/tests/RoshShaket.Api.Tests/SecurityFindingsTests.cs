using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using RoshShaket.Api.Security;
using Xunit;

namespace RoshShaket.Api.Tests;

public sealed class ForwardedHeadersSetupTests
{
    [Fact]
    public void Loopback_is_trusted_until_a_deploy_lists_its_own_proxies()
    {
        var options = new ForwardedHeadersOptions();
        ForwardedHeadersSetup.Apply(options, new ConfigurationBuilder().Build());

        Trusts(options, IPAddress.Loopback).Should().BeTrue();
        Trusts(options, IPAddress.IPv6Loopback).Should().BeTrue();
        Trusts(options, IPAddress.Parse("203.0.113.10")).Should().BeFalse();
        options.ForwardedHeaders.Should().HaveFlag(ForwardedHeaders.XForwardedFor);
        options.ForwardedHeaders.Should().HaveFlag(ForwardedHeaders.XForwardedProto);
    }

    [Fact]
    public void Configured_proxies_and_networks_are_trusted_and_junk_is_ignored()
    {
        var options = new ForwardedHeadersOptions();
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ForwardedHeaders:TrustLoopback"] = "false",
            ["ForwardedHeaders:ForwardLimit"] = "2",
            ["ForwardedHeaders:KnownProxies:0"] = "999.1.1.1",
            ["ForwardedHeaders:KnownProxies:1"] = "203.0.113.8",
            ["ForwardedHeaders:KnownNetworks:0"] = "not-a-cidr",
            ["ForwardedHeaders:KnownNetworks:1"] = "10.0.0.0/8"
        }).Build();

        ForwardedHeadersSetup.Apply(options, config);

        Trusts(options, IPAddress.Loopback).Should().BeFalse();
        Trusts(options, IPAddress.Parse("203.0.113.8")).Should().BeTrue();
        Trusts(options, IPAddress.Parse("10.1.2.3")).Should().BeTrue();
        Trusts(options, IPAddress.Parse("11.0.0.1")).Should().BeFalse();
        options.ForwardLimit.Should().Be(2);
    }

    [Fact]
    public void Session_lifetimes_stay_inside_a_safe_range()
    {
        new SessionSecurityOptions { AccessTokenMinutes = 15 }.AccessTokenLifetime.Should().Be(TimeSpan.FromMinutes(15));
        new SessionSecurityOptions { AccessTokenMinutes = 1 }.AccessTokenLifetime.Should().Be(TimeSpan.FromMinutes(5));
        new SessionSecurityOptions { AccessTokenMinutes = 1000 }.AccessTokenLifetime.Should().Be(TimeSpan.FromMinutes(60));
        new SessionSecurityOptions { RefreshTokenDays = 30 }.RefreshTokenLifetime.Should().Be(TimeSpan.FromDays(30));
        new SessionSecurityOptions { RefreshTokenDays = 90 }.RefreshTokenLifetime.Should().Be(TimeSpan.FromDays(30));
        new SessionSecurityOptions { RefreshReuseGraceSeconds = 0 }.RefreshReuseGrace.Should().Be(TimeSpan.Zero);
        new SessionSecurityOptions { RefreshReuseGraceSeconds = 60 }.RefreshReuseGrace.Should().Be(TimeSpan.FromSeconds(60));
    }

    private static bool Trusts(ForwardedHeadersOptions options, IPAddress ip) =>
        options.KnownProxies.Contains(ip) || options.KnownNetworks.Any(n => n.Contains(ip));
}

/// <summary>Production web CSP is the same string in the HTML meta tag and both Vercel configs, and it allows the API origin the client actually calls.</summary>
public sealed class SpaSecurityPolicyTests
{
    [Fact]
    public void Csp_matches_across_the_host_and_covers_the_configured_api()
    {
        var root = RepoRoot();
        var meta = Regex.Match(
            File.ReadAllText(Path.Combine(root, "client", "src", "index.html")),
            "http-equiv=\"Content-Security-Policy\" content=\"([^\"]+)\"");
        meta.Success.Should().BeTrue();
        var policy = meta.Groups[1].Value;

        Header(Path.Combine(root, "vercel.json")).Should().Be(policy);
        Header(Path.Combine(root, "client", "vercel.json")).Should().Be(policy);
        policy.Should().NotContain("unsafe-eval");
        policy.Should().Contain("script-src 'self'");
        policy.Should().NotContain("script-src 'self' 'unsafe-inline'");
        policy.Should().NotContain("frame-ancestors");

        var prod = Regex.Match(
            File.ReadAllText(Path.Combine(root, "client", "src", "environments", "environment.prod.ts")),
            @"apiBaseUrl:\s*'(https?://[^']+)'");
        prod.Success.Should().BeTrue();
        policy.Should().Contain(prod.Groups[1].Value);
        policy.Should().Contain("http://127.0.0.1:5080");

        Header(Path.Combine(root, "vercel.json"), "X-Frame-Options").Should().Be("DENY");
        var permissions = Header(Path.Combine(root, "vercel.json"), "Permissions-Policy");
        permissions.Should().Contain("camera=(self)");
        permissions.Should().NotContain("camera=()");
    }

    private static string Header(string vercelJson, string key = "Content-Security-Policy")
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(vercelJson));
        foreach (var group in doc.RootElement.GetProperty("headers").EnumerateArray())
        foreach (var header in group.GetProperty("headers").EnumerateArray())
            if (header.GetProperty("key").GetString() == key)
                return header.GetProperty("value").GetString()!;
        throw new InvalidOperationException($"missing {key} in {vercelJson}");
    }

    private static string RepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "client", "vercel.json")))
                return dir.FullName;
            dir = dir.Parent;
        }
        throw new InvalidOperationException("repo root not found");
    }
}

public sealed class ClientIpRateLimitTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Api_responses_carry_baseline_security_headers()
    {
        var res = await factory.CreateClient().GetAsync("/health");
        res.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        res.Headers.GetValues("X-Frame-Options").Should().Contain("DENY");
        res.Headers.GetValues("Referrer-Policy").Should().Contain("strict-origin-when-cross-origin");
        res.Headers.GetValues("Permissions-Policy").Single().Should().Contain("camera=()");
        res.Headers.GetValues("X-Permitted-Cross-Domain-Policies").Should().Contain("none");
        res.Headers.GetValues("Cross-Origin-Resource-Policy").Should().Contain("cross-origin");
        res.Headers.GetValues("X-XSS-Protection").Should().Contain("0");
        res.Headers.GetValues("Content-Security-Policy").Single().Should().Contain("default-src 'none'");
        res.Headers.Contains("Server").Should().BeFalse();
        res.Headers.Contains("Strict-Transport-Security").Should().BeFalse();
    }

    [Fact]
    public async Task A_loopback_proxy_is_trusted_so_each_forwarded_client_has_its_own_bucket()
    {
        var shared = IPAddress.Parse("127.0.0.1");
        for (var i = 0; i < 5; i++)
            (await EmailStart(factory, shared, "203.0.113.10", $"loopback-{i}@example.com")).Should().Be(StatusCodes.Status204NoContent);

        (await EmailStart(factory, shared, "203.0.113.10", "loopback-extra@example.com")).Should().Be(StatusCodes.Status429TooManyRequests);
        (await EmailStart(factory, shared, "203.0.113.11", "loopback-other@example.com")).Should().Be(StatusCodes.Status204NoContent);
    }

    [Fact]
    public async Task A_direct_client_cannot_pick_a_bucket_with_X_Forwarded_For()
    {
        var caller = IPAddress.Parse("198.51.100.10");
        for (var i = 0; i < 5; i++)
            (await EmailStart(factory, caller, $"203.0.113.{20 + i}", $"direct-{i}@example.com")).Should().Be(StatusCodes.Status204NoContent);

        (await EmailStart(factory, caller, "203.0.113.99", "direct-extra@example.com")).Should().Be(StatusCodes.Status429TooManyRequests);
        (await EmailStart(factory, IPAddress.Parse("198.51.100.11"), "203.0.113.99", "direct-other@example.com"))
            .Should().Be(StatusCodes.Status204NoContent);
    }

    internal static async Task<int> EmailStart(ApiFactory factory, IPAddress remote, string? forwardedFor, string email)
    {
        // CreateHandler runs after the request is built, so the peer address is what ForwardedHeaders sees.
        using var client = new HttpClient(factory.Server.CreateHandler(http =>
        {
            http.Connection.RemoteIpAddress = remote;
            if (forwardedFor is not null)
                http.Request.Headers["X-Forwarded-For"] = forwardedFor;
        }))
        { BaseAddress = factory.Server.BaseAddress };

        var res = await client.PostAsJsonAsync("/api/auth/email/start", new { email });
        return (int)res.StatusCode;
    }
}

public sealed class KnownProxyRateLimitTests(KnownProxyApiFactory factory) : IClassFixture<KnownProxyApiFactory>
{
    [Fact]
    public async Task A_configured_proxy_address_may_forward_the_client_ip()
    {
        var proxy = IPAddress.Parse("203.0.113.8");
        (await ClientIpRateLimitTests.EmailStart(factory, proxy, "198.51.100.20", "proxy-a@example.com"))
            .Should().Be(StatusCodes.Status204NoContent);
        (await ClientIpRateLimitTests.EmailStart(factory, proxy, "198.51.100.21", "proxy-b@example.com"))
            .Should().Be(StatusCodes.Status204NoContent);

        for (var i = 0; i < 4; i++)
            (await ClientIpRateLimitTests.EmailStart(factory, proxy, "198.51.100.20", $"proxy-a-{i}@example.com"))
                .Should().Be(StatusCodes.Status204NoContent);
        (await ClientIpRateLimitTests.EmailStart(factory, proxy, "198.51.100.20", "proxy-a-extra@example.com"))
            .Should().Be(StatusCodes.Status429TooManyRequests);
        (await ClientIpRateLimitTests.EmailStart(factory, proxy, "198.51.100.21", "proxy-b-2@example.com"))
            .Should().Be(StatusCodes.Status204NoContent);
    }
}

public sealed class KnownProxyApiFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("ForwardedHeaders:KnownProxies:0", "203.0.113.8");
    }
}

public sealed class NoGraceApiFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("Authentication:Session:RefreshReuseGraceSeconds", "0");
    }
}

public sealed class SessionRotationTests(ApiFactory factory, NoGraceApiFactory noGrace)
    : IClassFixture<ApiFactory>, IClassFixture<NoGraceApiFactory>
{
    [Fact]
    public async Task Refresh_rotates_and_a_second_tab_receives_the_same_successor()
    {
        var (client, access, refresh, expiresIn) = await SignIn(factory, "rotate@example.com");
        expiresIn.Should().Be(900);

        var first = await Refresh(client, refresh);
        first.Status.Should().Be(HttpStatusCode.OK);
        first.AccessToken.Should().NotBe(access);
        first.RefreshToken.Should().NotBe(refresh);
        first.ExpiresIn.Should().Be(900);

        var again = await Refresh(client, refresh);
        again.Status.Should().Be(HttpStatusCode.OK);
        again.RefreshToken.Should().Be(first.RefreshToken);
        again.AccessToken.Should().Be(first.AccessToken);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", first.AccessToken);
        (await client.GetAsync("/api/auth/me")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Reuse_after_the_grace_window_revokes_the_session()
    {
        var (client, _, refresh, _) = await SignIn(noGrace, "reuse@example.com");
        var rotated = await Refresh(client, refresh);
        rotated.Status.Should().Be(HttpStatusCode.OK);

        var stolen = await Refresh(client, refresh);
        stolen.Status.Should().Be(HttpStatusCode.Unauthorized);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", rotated.AccessToken);
        (await client.GetAsync("/api/auth/me")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        var successor = await Refresh(client, rotated.RefreshToken!);
        successor.Status.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Logout_revokes_the_access_token_immediately()
    {
        var (client, access, refresh, _) = await SignIn(factory, "logout@example.com");
        (await client.PostAsJsonAsync("/api/auth/logout", new { refreshToken = refresh })).StatusCode.Should().Be(HttpStatusCode.NoContent);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", access);
        (await client.GetAsync("/api/auth/me")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await Refresh(client, refresh)).Status.Should().Be(HttpStatusCode.Unauthorized);
    }

    private static async Task<(HttpClient Client, string AccessToken, string RefreshToken, long ExpiresIn)> SignIn(ApiFactory factory, string email)
    {
        var client = factory.CreateClient();
        (await client.PostAsJsonAsync("/api/auth/email/start", new { email })).EnsureSuccessStatusCode();
        var verify = await client.PostAsJsonAsync("/api/auth/email/verify", new { email, code = factory.Email.Codes[email] });
        verify.EnsureSuccessStatusCode();
        var json = await verify.Content.ReadFromJsonAsync<JsonElement>();
        return (client,
            json.GetProperty("accessToken").GetString()!,
            json.GetProperty("refreshToken").GetString()!,
            json.GetProperty("expiresIn").GetInt64());
    }

    private static async Task<(HttpStatusCode Status, string? AccessToken, string? RefreshToken, long ExpiresIn)> Refresh(HttpClient client, string refreshToken)
    {
        var res = await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken });
        if (!res.IsSuccessStatusCode)
            return (res.StatusCode, null, null, 0);
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        return (res.StatusCode,
            json.GetProperty("accessToken").GetString(),
            json.GetProperty("refreshToken").GetString(),
            json.GetProperty("expiresIn").GetInt64());
    }
}
