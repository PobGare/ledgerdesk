const endpoint = "https://ledgerdesk-visitor.9poblox.workers.dev/proof";

export class VisitorError extends Error {}

// Only retry the credential-free GET. Never replay an account mutation.
export async function visitorProof(
  request = fetch,
  pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await pause(attempt * 500);
    try {
      const response = await request(endpoint, {
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const proof = await response.text();
        if (/^v1\.\d{10}\.[0-9a-f]{64}\.[0-9a-f]{64}$/.test(proof)) return proof;
        break;
      }
      if (response.status === 429)
        throw new VisitorError("Visitor verification is busy. Please try again later.");
      if (response.status < 500 && response.status !== 408) break;
    } catch (error) {
      if (error instanceof VisitorError) throw error;
    }
  }
  throw new VisitorError(
    "Could not reach visitor verification. Check your connection and allow ledgerdesk-visitor.9poblox.workers.dev, then retry.",
  );
}
