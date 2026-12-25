import type { AppArtifactFile } from "@/lib/types";

export const DEMO_WEBAPP_TITLE = "AtomBoard · 研发看板与专注计时台";
export const DEMO_WEBAPP_DESCRIPTION =
  "支持任务新增、状态流转（待办/进行中/已完成）、优先级筛选、实时完成率统计与 25 分钟番茄钟计时器的交互式 Web 应用。";

export const DEMO_WEBAPP_FILES: AppArtifactFile[] = [
  {
    path: "index.html",
    content: `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AtomBoard · 研发看板与专注工作台</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <span class="logo">⚛</span>
        <div>
          <h1>AtomBoard</h1>
          <p>Generated live by My Atoms AI Agent</p>
        </div>
      </div>

      <div class="pomodoro" id="pomodoro">
        <span class="timer-label">番茄专注</span>
        <span class="timer-display" id="timerDisplay">25:00</span>
        <button class="btn btn-primary" id="timerToggle">开始</button>
        <button class="btn btn-ghost" id="timerReset">重置</button>
      </div>
    </header>

    <section class="stats-bar">
      <div class="stat-card">
        <span class="stat-label">总任务</span>
        <strong id="statTotal">0</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">进行中</span>
        <strong id="statDoing" class="accent-indigo">0</strong>
      </div>
      <div class="stat-card">
        <span class="stat-label">已完成</span>
        <strong id="statDone" class="accent-emerald">0</strong>
      </div>
      <div class="stat-card progress-card">
        <div class="progress-head">
          <span class="stat-label">迭代完成度</span>
          <span id="statPct" class="mono">0%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" id="progressFill"></div>
        </div>
      </div>
    </section>

    <section class="toolbar">
      <form id="addTaskForm" class="add-form">
        <input id="taskInput" type="text" placeholder="输入新的研发任务，例如：补充 leaseToken 并发单元测试..." required />
        <select id="prioritySelect">
          <option value="P0">P0 紧急</option>
          <option value="P1" selected>P1 高优</option>
          <option value="P2">P2 常规</option>
        </select>
        <button type="submit" class="btn btn-primary">+ 添加任务</button>
      </form>

      <div class="filters" id="priorityFilters">
        <button class="chip active" data-filter="ALL">全部</button>
        <button class="chip" data-filter="P0">P0</button>
        <button class="chip" data-filter="P1">P1</button>
        <button class="chip" data-filter="P2">P2</button>
      </div>
    </section>

    <main class="board">
      <div class="column" data-col="todo">
        <div class="col-header">
          <span>待处理 Todo</span>
          <span class="badge" id="count-todo">0</span>
        </div>
        <div class="col-body" id="col-todo"></div>
      </div>

      <div class="column" data-col="doing">
        <div class="col-header">
          <span>进行中 Doing</span>
          <span class="badge badge-indigo" id="count-doing">0</span>
        </div>
        <div class="col-body" id="col-doing"></div>
      </div>

      <div class="column" data-col="done">
        <div class="col-header">
          <span>已完成 Done</span>
          <span class="badge badge-emerald" id="count-done">0</span>
        </div>
        <div class="col-body" id="col-done"></div>
      </div>
    </main>
  </div>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    path: "styles.css",
    content: `:root {
  --bg: #080b12;
  --panel: #101522;
  --card: #151c2e;
  --border: #242f47;
  --text: #eef2ff;
  --muted: #8b98b8;
  --indigo: #6366f1;
  --emerald: #10b981;
  --amber: #f59e0b;
  --rose: #f43f5e;
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  background: radial-gradient(circle at top right, #141c36 0%, var(--bg) 52%);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", sans-serif;
  min-height: 100vh;
  padding: 18px;
}

.shell {
  max-width: 1080px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: rgba(16, 21, 34, 0.88);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px 16px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.logo {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #6366f1, #06b6d4);
  font-size: 18px;
}

.brand h1 { font-size: 16px; font-weight: 700; }
.brand p { font-size: 11px; color: var(--muted); }

.pomodoro {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #0b0f19;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 6px 10px;
}

.timer-label { font-size: 11px; color: var(--muted); }
.timer-display {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 16px;
  font-weight: 700;
  color: #a5b4fc;
  min-width: 52px;
  text-align: center;
}

.btn {
  border: none;
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.12s, background 0.15s;
}
.btn:active { transform: scale(0.97); }
.btn-primary { background: var(--indigo); color: #fff; }
.btn-primary:hover { background: #4f46e5; }
.btn-ghost { background: #1a2235; color: var(--muted); }
.btn-ghost:hover { color: #fff; }

.stats-bar {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
}

.stat-card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.stat-label { font-size: 11px; color: var(--muted); }
.stat-card strong { font-size: 20px; font-family: ui-monospace, monospace; }
.accent-indigo { color: #818cf8; }
.accent-emerald { color: #34d399; }

.progress-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.mono { font-family: ui-monospace, monospace; font-size: 12px; color: #34d399; }
.progress-track {
  margin-top: 6px;
  height: 7px;
  border-radius: 999px;
  background: #1b2338;
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #6366f1, #10b981);
  transition: width 0.3s ease;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
}

.add-form {
  display: flex;
  flex: 1;
  min-width: 260px;
  gap: 8px;
}
.add-form input, .add-form select {
  background: var(--panel);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 9px;
  padding: 8px 11px;
  font-size: 12px;
  outline: none;
}
.add-form input { flex: 1; }
.add-form input:focus, .add-form select:focus { border-color: var(--indigo); }

.filters { display: flex; gap: 6px; }
.chip {
  background: var(--panel);
  border: 1px solid var(--border);
  color: var(--muted);
  border-radius: 999px;
  padding: 5px 11px;
  font-size: 11px;
  cursor: pointer;
}
.chip.active {
  background: rgba(99, 102, 241, 0.22);
  border-color: var(--indigo);
  color: #e0e7ff;
}

.board {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 12px;
}

.column {
  background: rgba(16, 21, 34, 0.78);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 280px;
}

.col-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
  font-weight: 600;
  color: #cbd5e1;
}

.badge {
  background: #1d263b;
  color: var(--muted);
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-family: ui-monospace, monospace;
}
.badge-indigo { background: rgba(99, 102, 241, 0.22); color: #a5b4fc; }
.badge-emerald { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }

.col-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.task-card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 11px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color 0.15s;
}
.task-card:hover { border-color: #42527a; }

.task-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.task-title { font-size: 12.5px; line-height: 1.45; color: #f1f5f9; }
.prio {
  font-size: 10px;
  font-family: ui-monospace, monospace;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 5px;
  flex-shrink: 0;
}
.prio-P0 { background: rgba(244, 63, 94, 0.2); color: #fda4af; }
.prio-P1 { background: rgba(245, 158, 11, 0.2); color: #fcd34d; }
.prio-P2 { background: rgba(99, 102, 241, 0.2); color: #c7d2fe; }

.task-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.move-btns { display: flex; gap: 4px; }
.mini-btn {
  background: #1d2740;
  border: 1px solid #2b3859;
  color: #cbd5e1;
  border-radius: 6px;
  padding: 3px 7px;
  font-size: 10.5px;
  cursor: pointer;
}
.mini-btn:hover { background: #29375a; color: #fff; }
.mini-del { color: #fda4af; border-color: rgba(244, 63, 94, 0.35); }
.mini-del:hover { background: rgba(244, 63, 94, 0.2); }`,
  },
  {
    path: "app.js",
    content: `const initialTasks = [
  { id: "t1", title: "修复高并发任务队列 leaseToken 幂等校验 (#12)", priority: "P0", status: "doing" },
  { id: "t2", title: "接入 Trace 执行瀑布图与 TTFT 首字延迟监控", priority: "P1", status: "done" },
  { id: "t3", title: "补充指数退避算法边界条件单元测试 (#18)", priority: "P1", status: "todo" },
  { id: "t4", title: "完善 /compact 上下文安全切分文档", priority: "P2", status: "done" }
];

let tasks = [...initialTasks];
let activeFilter = "ALL";

// Pomodoro timer state
let remainingSec = 25 * 60;
let timerId = null;

function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return m + ":" + s;
}

const timerDisplay = document.getElementById("timerDisplay");
const timerToggle = document.getElementById("timerToggle");
const timerReset = document.getElementById("timerReset");

timerToggle.addEventListener("click", () => {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
    timerToggle.textContent = "继续";
    return;
  }
  timerToggle.textContent = "暂停";
  timerId = setInterval(() => {
    if (remainingSec > 0) {
      remainingSec -= 1;
      timerDisplay.textContent = formatTime(remainingSec);
    } else {
      clearInterval(timerId);
      timerId = null;
      timerToggle.textContent = "完成!";
    }
  }, 1000);
});

timerReset.addEventListener("click", () => {
  if (timerId) clearInterval(timerId);
  timerId = null;
  remainingSec = 25 * 60;
  timerDisplay.textContent = formatTime(remainingSec);
  timerToggle.textContent = "开始";
});

function moveTask(id, nextStatus) {
  tasks = tasks.map((t) => (t.id === id ? { ...t, status: nextStatus } : t));
  render();
}

function deleteTask(id) {
  tasks = tasks.filter((t) => t.id !== id);
  render();
}

function render() {
  const filtered = activeFilter === "ALL" ? tasks : tasks.filter((t) => t.priority === activeFilter);
  const cols = { todo: [], doing: [], done: [] };
  filtered.forEach((t) => cols[t.status]?.push(t));

  ["todo", "doing", "done"].forEach((colKey) => {
    const container = document.getElementById("col-" + colKey);
    document.getElementById("count-" + colKey).textContent = cols[colKey].length;
    container.innerHTML = "";

    cols[colKey].forEach((task) => {
      const card = document.createElement("div");
      card.className = "task-card";
      card.innerHTML = \`
        <div class="task-top">
          <span class="task-title"></span>
          <span class="prio prio-\${task.priority}">\${task.priority}</span>
        </div>
        <div class="task-actions">
          <div class="move-btns"></div>
          <button class="mini-btn mini-del" type="button">删除</button>
        </div>
      \`;
      card.querySelector(".task-title").textContent = task.title;

      const moveBox = card.querySelector(".move-btns");
      if (colKey !== "todo") {
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "← 待办";
        b.onclick = () => moveTask(task.id, "todo");
        moveBox.appendChild(b);
      }
      if (colKey !== "doing") {
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "进行中";
        b.onclick = () => moveTask(task.id, "doing");
        moveBox.appendChild(b);
      }
      if (colKey !== "done") {
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "完成 ✓";
        b.onclick = () => moveTask(task.id, "done");
        moveBox.appendChild(b);
      }

      card.querySelector(".mini-del").onclick = () => deleteTask(task.id);
      container.appendChild(card);
    });
  });

  const total = tasks.length;
  const doingCount = tasks.filter((t) => t.status === "doing").length;
  const doneCount = tasks.filter((t) => t.status === "done").length;
  const pct = total === 0 ? 0 : Math.round((doneCount / total) * 100);

  document.getElementById("statTotal").textContent = total;
  document.getElementById("statDoing").textContent = doingCount;
  document.getElementById("statDone").textContent = doneCount;
  document.getElementById("statPct").textContent = pct + "%";
  document.getElementById("progressFill").style.width = pct + "%";
}

document.getElementById("addTaskForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("taskInput");
  const prio = document.getElementById("prioritySelect");
  const title = input.value.trim();
  if (!title) return;
  tasks.unshift({
    id: "t_" + Date.now(),
    title,
    priority: prio.value,
    status: "todo"
  });
  input.value = "";
  render();
});

document.getElementById("priorityFilters").addEventListener("click", (e) => {
  const btn = e.target.closest(".chip");
  if (!btn) return;
  activeFilter = btn.dataset.filter;
  document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  render();
});

render();`,
  },
];
