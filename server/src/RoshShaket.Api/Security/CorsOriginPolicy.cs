using System.Text.RegularExpressions;

namespace RoshShaket.Api.Security;

/// <summary>
/// Who may call the API from a browser. Exact origins cover production, local dev, and the
/// iOS/Android webviews. Patterns cover this project's own Vercel previews: a * matches one or
/// more characters other than ".", so it cannot open every *.vercel.app site.
/// </summary>
public sealed class CorsSettings
{
    public const string Section = "Cors";

    public string[] Origins { get; set; } = [];

    public string[] OriginPatterns { get; set; } = [];
}

public static class CorsOriginPolicy
{
    public static bool IsAllowed(string? origin, IEnumerable<string>? exactOrigins, IEnumerable<string>? originPatterns)
    {
        if (!TryCanonicalize(origin, out var canonical))
            return false;

        if (exactOrigins is not null)
        {
            foreach (var candidate in exactOrigins)
            {
                // A "*" here used to mean "any vercel.app host". It is never an exact origin.
                if (string.IsNullOrWhiteSpace(candidate) || candidate.Contains('*'))
                    continue;
                if (TryCanonicalize(candidate, out var exact) && exact == canonical)
                    return true;
            }
        }

        if (originPatterns is null)
            return false;

        foreach (var pattern in originPatterns)
        {
            if (string.IsNullOrWhiteSpace(pattern) || !pattern.Contains('*'))
                continue;
            if (!TryCanonicalizePattern(pattern, out var canonicalPattern))
                continue;
            if (Matches(canonical, canonicalPattern))
                return true;
        }

        return false;
    }

    public static bool TryCanonicalize(string? origin, out string canonical)
    {
        canonical = "";
        if (string.IsNullOrWhiteSpace(origin))
            return false;
        if (!Uri.TryCreate(origin.Trim(), UriKind.Absolute, out var uri))
            return false;
        if (!string.IsNullOrEmpty(uri.UserInfo))
            return false;
        if (uri.AbsolutePath is not ("/" or ""))
            return false;
        if (!string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
            return false;
        if (string.IsNullOrEmpty(uri.Host))
            return false;

        var scheme = uri.Scheme.ToLowerInvariant();
        var host = uri.IdnHost.ToLowerInvariant();
        canonical = uri.IsDefaultPort ? $"{scheme}://{host}" : $"{scheme}://{host}:{uri.Port}";
        return true;
    }

    private static bool TryCanonicalizePattern(string pattern, out string canonical)
    {
        canonical = "";
        var trimmed = pattern.Trim();
        var schemeEnd = trimmed.IndexOf("://", StringComparison.Ordinal);
        if (schemeEnd <= 0)
            return false;
        var rest = trimmed[(schemeEnd + 3)..];
        if (rest.Length == 0 || rest.Contains('/') || rest.Contains('?') || rest.Contains('#') || rest.Contains('@'))
            return false;

        canonical = trimmed[..schemeEnd].ToLowerInvariant() + "://" + rest.ToLowerInvariant();
        return true;
    }

    private static bool Matches(string origin, string pattern)
    {
        var regex = "^" + string.Join("[^.]+", pattern.Split('*').Select(Regex.Escape)) + "$";
        return Regex.IsMatch(origin, regex, RegexOptions.CultureInvariant);
    }
}
