"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { PresenceItem, Reveal } from "./presence";
import { useConfirmation } from "./confirm-dialog";
import { Button } from "./ui/button";

type Token = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

const when = (iso: string | null) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never";

async function send(method: string, body?: object) {
  const response = await fetch("/api/tokens", {
    method, cache: "no-store",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return result;
}

export function AiAccess({ initial, endpoint }: { initial: Token[]; endpoint: string }) {
  const [tokens, setTokens] = useState(initial);
  const [name, setName] = useState("Claude Code");
  const [created, setCreated] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { confirm, confirmation } = useConfirmation();

  async function create(e: React.FormEvent) {
    e.preventDefault(); setPending(true); setError("");
    try {
      const { token, ...row } = await send("POST", { name });
      setCreated(token); setTokens((list) => [row, ...list]);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create the token."); }
    finally { setPending(false); }
  }

  async function revoke(token: Token) {
    const ok = await confirm({
      title: `Revoke "${token.name}"?`,
      description: "Any AI app using this token loses access to Relay immediately. This cannot be undone.",
      action: "Revoke token",
    });
    if (!ok) return;
    setError("");
    try {
      await send("DELETE", { id: token.id });
      setTokens((list) => list.filter((t) => t.id !== token.id));
      toast.success("Token revoked.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not revoke the token."); }
  }

  const command = created && `claude mcp add --transport http relay ${endpoint} --header "Authorization: Bearer ${created}"`;
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Copied."));

  return <div className="stack">
    <p className="muted">Let AI apps such as Claude Code use your Relay tools at <code className="break-all">{endpoint}</code>. Each token has full access to this workspace.</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={create}>
      <div className="field grow"><label htmlFor="token-name">Token name</label>
        <input id="token-name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></div>
      <Button type="submit" variant="outline" disabled={pending}>Create token</Button>
    </form>
    <Reveal show={created !== null}>{created && <div className="stack" role="status">
      <p><strong>Copy this token now.</strong> It will not be shown again.</p>
      <code className="break-all">{created}</code>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => copy(created)}>Copy token</Button>
        <Button variant="outline" onClick={() => copy(command!)}>Copy Claude Code command</Button>
        <Button variant="ghost" onClick={() => setCreated(null)}>Done</Button>
      </div>
    </div>}</Reveal>
    <Reveal show={tokens.length > 0}><ul className="stack" aria-label="Access tokens"><AnimatePresence initial={false}>
      {tokens.map((t) => <PresenceItem key={t.id} className="flex items-center justify-between gap-2">
        <div><p>{t.name}</p><p className="muted" suppressHydrationWarning>Created {when(t.createdAt)} · Last used {when(t.lastUsedAt)}</p></div>
        <Button variant="destructive" onClick={() => revoke(t)}>Revoke</Button>
      </PresenceItem>)}
    </AnimatePresence></ul></Reveal>
    {error && <p role="alert" className="error-message">{error}</p>}
    {confirmation}
  </div>;
}
