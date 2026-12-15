using System.Security.Cryptography;
using System.Text;

// The signed value is a rate-limit partition only. Reusing a proof consumes
// the same quota. It never authenticates a user or grants workspace access.
public static class Visitor
{
    public static string? Verify(string? proof, string key, long now)
    {
        if (proof is not { Length: 143 } || !proof.StartsWith("v1.", StringComparison.Ordinal)
            || proof[13] != '.' || proof[78] != '.'
            || !long.TryParse(proof.AsSpan(3, 10), out var issued)
            || issued < now - 120 || issued > now + 10) return null;
        var hash = HMACSHA256.HashData(Encoding.ASCII.GetBytes(key), Encoding.ASCII.GetBytes(proof[..78]));
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Convert.ToHexStringLower(hash)),
            Encoding.ASCII.GetBytes(proof[79..])) ? proof[14..78] : null;
    }
}
