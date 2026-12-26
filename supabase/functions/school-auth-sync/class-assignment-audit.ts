export type AuthSourceUser = {
  id: string | number;
  username: string;
  full_name?: string | null;
  role: string;
  class_ids: unknown;
};

export type SourceClass = {
  id: string | number;
  teacher_user?: string | null;
  teacher_name?: string | null;
};

function identity(value: unknown): string {
  return typeof value === "string" ? value.trim().normalize("NFKC").toLowerCase() : "";
}

export function parseAssignedClassIds(value: unknown): string[] {
  let parsed = value;
  if (typeof value === "string") {
    try { parsed = JSON.parse(value); } catch { throw new Error("invalid_class_scope"); }
  }
  if (!Array.isArray(parsed) || parsed.length > 100) throw new Error("invalid_class_scope");
  const ids = parsed.map(item => String(item).trim());
  if (ids.some(id => !id || id.length > 128) || new Set(ids).size !== ids.length) {
    throw new Error("invalid_class_scope");
  }
  return ids;
}

/**
 * Fail closed before mirroring teacher credentials when class_ids points to
 * a missing class or conflicts with the class row's assigned teacher identity.
 * The PWA supports both username<->teacher_user and full_name/username<->teacher_name
 * conventions, so either exact normalized identity pair is accepted.
 */
export function validateTeacherClassAssignments(
  users: AuthSourceUser[],
  classes: SourceClass[],
): void {
  const byId = new Map<string, SourceClass>();
  for (const row of classes) {
    if (row?.id === undefined || row?.id === null) throw new Error("invalid_source_class");
    const id = String(row.id).trim();
    if (!id || id.length > 128 || byId.has(id)) throw new Error("invalid_source_class");
    byId.set(id, row);
  }

  for (const user of users) {
    const role = user.role === "admin" ? "manager" : user.role;
    if (role !== "teacher") continue;
    const ids = parseAssignedClassIds(user.class_ids);
    const username = identity(user.username);
    const fullName = identity(user.full_name);
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) throw new Error("teacher_class_assignment_missing_class");
      const teacherUser = identity(row.teacher_user);
      const teacherName = identity(row.teacher_name);
      const usernameMatch = !!username && !!teacherUser && username === teacherUser;
      const nameMatch = !!teacherName && !!(fullName || username) &&
        (teacherName === fullName || teacherName === username);
      if (!usernameMatch && !nameMatch) {
        throw new Error("teacher_class_assignment_identity_mismatch");
      }
    }
  }
}
