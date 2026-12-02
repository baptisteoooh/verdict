import { PublicKey } from "@solana/web3.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

/** Proxies the pm-AMM devnet mUSDC faucet (1000 mUSDC, once per hour per wallet). */
export async function POST(req: Request) {
  let wallet: string;
  try {
    ({ wallet } = (await req.json()) as { wallet: string });
    new PublicKey(wallet);
  } catch {
    return Response.json({ error: "Send a valid wallet address." }, { status: 400 });
  }
  try {
    const res = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet }),
      cache: "no-store",
    });
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text.slice(0, 300) };
    }
    if (!res.ok) {
      const d = data as { error?: string; message?: string };
      const msg =
        res.status === 429
          ? "The faucet allows one claim per hour per wallet. Try again later."
          : d.error ?? d.message ?? `Faucet error (${res.status}).`;
      return Response.json({ error: msg }, { status: res.status });
    }
    return Response.json(data);
  } catch {
    return Response.json({ error: "The faucet is unreachable right now." }, { status: 502 });
  }
}
