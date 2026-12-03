import { FleetClient } from "../components/FleetClient";
import { getJson, type Machine } from "../lib/api";

export default async function Fleet() {
  try {
    const machines = await getJson<Machine[]>("/machines");
    return <FleetClient initialMachines={machines} />;
  } catch (error) {
    return (
      <section className="panel error">
        <h1>Fleet unavailable</h1>
        <p>{String(error)}</p>
        <p>Start both services from the project folder:</p>
        <pre>make seed && make dev</pre>
        <a href="/">Retry fleet request</a>
      </section>
    );
  }
}
