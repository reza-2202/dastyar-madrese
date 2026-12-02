import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const start = html.indexOf("async function queryHomework(classIds)");
const end = html.indexOf("function studentName(", start);
assert.ok(start >= 0 && end > start, "scoped homework query must exist");
const source = html.slice(start, end).trim();

const classwideLoadStart = html.indexOf("async function load(force)", html.indexOf("dastyar-classwide-homework-20261127"));
const classwideLoadEnd = html.indexOf("async function saveTask()", classwideLoadStart);
assert.ok(classwideLoadStart >= 0 && classwideLoadEnd > classwideLoadStart, "classwide homework loader must exist");
const classwideLoad = html.slice(classwideLoadStart, classwideLoadEnd);
assert.ok(classwideLoad.includes("select('id,class_id,class_name,title,items,assigned_by,assigned_at,due_date,active')"), "classwide task read must project only fields used by its UI");
assert.ok(classwideLoad.includes("select('id,task_id,class_id,student_id,status,comment,created_at,teacher_name')"), "classwide feedback read must project only fields used by its UI");
assert.ok((classwideLoad.match(/\.eq\('class_id',String\(classId\)\)/g) || []).length === 2, "both classwide reads must stay server-filtered by class");

function harness({ online = true, tasks = [], feedback = [] } = {}) {
  const calls = [];
  const state = { tasks: [{ id: "old-task" }], feedback: [{ id: "old-feedback" }], loadedAt: 0 };
  const window = { isOffline: false };
  function db() {
    return {
      from(table) {
        const call = { table, selected: null, orderBy: null, limit: null, filters: [] };
        calls.push(call);
        const builder = {
          select(columns) { call.selected = columns; return builder; },
          order(column, options) { call.orderBy = { column, options }; return builder; },
          limit(value) { call.limit = value; return builder; },
          in(column, values) { call.filters.push({ column, values: values.map(String) }); return builder; },
          then(resolve, reject) {
            const rows = table === "sa_homework_tasks" ? tasks : feedback;
            const filtered = call.filters.reduce((current, filter) => current.filter(row =>
              filter.values.includes(String(row[filter.column]))
            ), rows);
            return Promise.resolve({ data: filtered, error: null }).then(resolve, reject);
          }
        };
        return builder;
      }
    };
  }
  const context = vm.createContext({ db, navigator: { onLine: online }, window, state, Date, Promise, Error });
  const query = vm.runInContext(source + "\nqueryHomework", context);
  return { query, state, window, calls };
}

{
  const tasks = [
    { id: "t1", class_id: "c1" },
    { id: "t2", class_id: "c2" },
    { id: "t3", class_id: "c3" }
  ];
  const feedback = [
    { id: "f1", class_id: "c1" },
    { id: "f2", class_id: "c3" }
  ];
  const h = harness({ tasks, feedback });
  await h.query(["c1", "c2"]);
  assert.deepEqual(h.calls.map(x => x.table).sort(), ["sa_homework_feedback", "sa_homework_tasks"]);
  for (const call of h.calls) {
    assert.equal(call.filters.length, 1, call.table + " must have one server-side class filter");
    assert.equal(call.filters[0].column, "class_id");
    assert.deepEqual(call.filters[0].values, ["c1", "c2"]);
  }
  assert.deepEqual(Array.from(h.state.tasks, x => x.id), ["t1", "t2"]);
  assert.deepEqual(Array.from(h.state.feedback, x => x.id), ["f1"]);
  assert.equal(h.window.__dastyarHomeworkTasks, h.state.tasks);
}

{
  const h = harness({ tasks: [{ id: "t1", class_id: "c1" }], feedback: [{ id: "f1", class_id: "c1" }] });
  await h.query([]);
  assert.equal(h.calls.length, 0, "teacher with no assigned classes must not request either table");
  assert.equal(h.state.tasks.length, 0);
  assert.equal(h.state.feedback.length, 0);
  assert.equal(h.window.__dastyarHomeworkTasks, h.state.tasks);
}

{
  const h = harness({ tasks: [{ id: "t1", class_id: "c1" }, { id: "t2", class_id: "c2" }] });
  await h.query(null);
  assert.equal(h.calls.length, 2, "manager path should retain both table reads");
  assert.ok(h.calls.every(x => x.filters.length === 0), "manager path must not be restricted to a teacher class list");
  assert.equal(h.state.tasks.length, 2);
}

{
  const h = harness({ online: false });
  await assert.rejects(h.query(["c1"]), /اتصال اینترنت لازم است/);
  assert.equal(h.calls.length, 0, "offline query must not contact Supabase");
}

console.log("Homework query-scope runtime tests passed.");
