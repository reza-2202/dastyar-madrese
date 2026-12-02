/** Fail closed before allocating a replica sync generation when the source schema is not ready. */
export async function assertAuthRevisionProbe(response: Response): Promise<void> {
  if (!response.ok) throw new Error("source_auth_revision_not_ready");
  let rows: unknown;
  try {
    rows = await response.json();
  } catch {
    throw new Error("source_auth_revision_probe_invalid");
  }
  if (!Array.isArray(rows)) throw new Error("source_auth_revision_probe_invalid");
}
