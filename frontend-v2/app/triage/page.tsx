import { TriageBoard } from "@/components/TriageBoard";
import { getJson, type Machine } from "@/lib/api";

export default async function TriagePage() {
  try {
    const machines = await getJson<Machine[]>("/machines");
    return <TriageBoard initialMachines={machines} />;
  } catch (error) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <section className="border border-ember/50 bg-surface p-6 rounded-[2px]">
          <p className="font-mono text-xs uppercase tracking-wider text-ember">API Unavailable</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink">Cannot reach Prognos replay backend</h1>
          <p className="mt-2 text-sm text-muted">{String(error)}</p>
          <pre className="mt-4 border border-hairline bg-bg p-3 font-mono text-xs text-ink">
            make seed &amp;&amp; make dev
          </pre>
        </section>
      </main>
    );
  }
}
