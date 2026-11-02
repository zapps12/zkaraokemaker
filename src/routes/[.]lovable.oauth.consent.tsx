import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";

interface OAuthDetails {
  client?: { name?: string; client_name?: string; uri?: string } | null;
  redirect_uri?: string;
  redirect_url?: string;
  redirect_to?: string;
  scope?: string;
}
type OAuthResult = { data: OAuthDetails | null; error: { message: string } | null };
interface OAuthApi {
  getAuthorizationDetails(id: string): Promise<OAuthResult>;
  approveAuthorization(id: string): Promise<OAuthResult>;
  denyAuthorization(id: string): Promise<OAuthResult>;
}
const oauth = () => (supabase.auth as unknown as { oauth: OAuthApi }).oauth;

export const Route = createFileRoute("/.lovable/oauth/consent")({
  ssr: false,
  head: () => ({ meta: [{ title: "Connect an app — ZKARAOKE Maker" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (s: Record<string, unknown>) => ({
    authorization_id: typeof s["authorization_id"] === "string" ? s["authorization_id"] : "",
  }),
  beforeLoad: async ({ search, location }) => {
    if (!search.authorization_id) throw new Error("This connection link is missing its authorization id.");
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: "/auth", search: { next: location.pathname + location.searchStr } });
  },
  loader: async ({ location }) => {
    const id = new URLSearchParams(location.search).get("authorization_id")!;
    const { data, error } = await oauth().getAuthorizationDetails(id);
    if (error) throw new Error(error.message);
    const immediate = data?.redirect_url ?? data?.redirect_to;
    if (immediate && !data?.client) throw redirect({ href: immediate });
    return data;
  },
  component: Consent,
  errorComponent: ({ error }) => (
    <main className="min-h-screen flex items-center justify-center p-6 text-center">
      <p>Could not load this connection request: {error instanceof Error ? error.message : String(error)}. It may have expired — start the connection again from your assistant.</p>
    </main>
  ),
});

function Consent() {
  const details = Route.useLoaderData();
  const { authorization_id } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? "")); }, []);
  const client = details?.client?.name ?? details?.client?.client_name ?? "An app";
  const scopes = (details?.scope ?? "").split(/\s+/).filter(Boolean);
  const label = (s: string) =>
    s === "openid" ? "Confirm who you are" : s === "email" ? "Share your email address" : s === "profile" ? "Share your basic profile" : `Additional permission requested: ${s}`;

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const { data, error } = approve
      ? await oauth().approveAuthorization(authorization_id)
      : await oauth().denyAuthorization(authorization_id);
    if (error) { setBusy(false); setError(error.message); return; }
    const target = data?.redirect_url ?? data?.redirect_to;
    if (!target) { setBusy(false); setError("No redirect was returned. Try connecting again."); return; }
    window.location.href = target;
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <Logo className="h-10 mb-8" />
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card/60 p-6 space-y-4">
        <h1 className="text-xl font-bold">Connect {client} to ZKARAOKE Maker</h1>
        {email && <p className="text-sm text-muted-foreground">Signed in as {email}</p>}
        <p className="text-sm">{client} will be able to list your karaoke projects, read their synced lyrics, and create new projects as you.</p>
        {details?.redirect_uri && <p className="text-xs text-muted-foreground break-all">Returns to {details.redirect_uri}</p>}
        {scopes.length > 0 && (
          <ul className="text-sm list-disc pl-5">{scopes.map((s) => <li key={s}>{label(s)}</li>)}</ul>
        )}
        <p className="text-xs text-muted-foreground">This does not bypass this app's permissions — it only sees your own projects.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>Approve</Button>
          <Button className="flex-1" variant="outline" disabled={busy} onClick={() => decide(false)}>Cancel connection</Button>
        </div>
      </div>
    </main>
  );
}
