import { actionsPreflight, actionsResponse } from "@/lib/server/actions";

export const dynamic = "force-static";

/** Maps market pages to their Solana Action, so a shared market URL unfurls as a Blink. */
export function GET() {
  return actionsResponse({
    rules: [
      { pathPattern: "/market/*", apiPath: "/api/actions/market/*" },
      { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
    ],
  });
}

export function OPTIONS() {
  return actionsPreflight();
}
