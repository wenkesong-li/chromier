import React, { useState, useRef, useEffect } from "react";
import {
  Plus,
  Search,
  Globe2,
  ListChecks,
  Play,
  Pencil,
  Trash2,
  X,
  Square,
  Check,
  ArrowUpRight,
} from "lucide-react";

const engines = {
  url: "打开网址",
  google: "Google",
  bing: "Bing",
  baidu: "百度",
  duckduckgo: "DuckDuckGo",
};
const flip = (xs: string[], v: string) =>
  xs.includes(v) ? xs.filter((x) => x !== v) : [...xs, v];

function validateUrl(raw: string) {
  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol))
      return "仅支持 HTTP 或 HTTPS 协议的完整网址";
    if (u.username || u.password) return "网址不允许包含账号或密码凭据";
    return "";
  } catch {
    return "请输入包含 https:// 或 http:// 的完整网址";
  }
}

export function Tasks({ visible, profiles, active, call, count, notify }: any) {
  const [items, set] = useState<any[]>([]),
    [checked, mark] = useState<string[]>([]),
    [q, query] = useState(""),
    [edit, E] = useState<any>(),
    [err, error] = useState(""),
    [search, S] = useState(""),
    [report, R] = useState<any>(),
    [saving, saveBusy] = useState(false),
    [intervalMs, setIntervalMs] = useState(450);
  const stop = useRef(false),
    [ready, readySet] = useState(false);

  const replace = (rows) => {
    set(rows);
    count(rows.length);
    readySet(true);
  };
  useEffect(() => {
    call("tasks")
      .then(replace)
      .catch((e) => error(e.message));
  }, []);
  useEffect(() => {
    if (!visible) {
      E(null);
      mark([]);
    }
  }, [visible]);

  const names = new Map(profiles.map((p) => [p.id, p.name]));
  const label = (t) =>
    t.profiles.map((id) => names.get(id) || "环境已删除").join("、");
  const shown = items.filter((t) =>
    [t.name, t.value, engines[t.engine], label(t)]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const selected = shown.filter((t) => checked.includes(t.id));
  const busy = report?.running || saving;

  const begin = (rows: any[] = [], action = "edit") => {
    const one = rows.length === 1 ? rows[0] : null;
    error("");
    S("");
    E({
      action,
      ids: rows.map((t) => t.id),
      name: one?.name || "",
      value: one?.value || "",
      engine: one?.engine || (rows.length ? "" : "url"),
      profiles:
        one?.profiles.filter((id) => names.has(id)) ||
        (rows.length ? [] : profiles.length === 1 ? [profiles[0].id] : []),
    });
  };

  const save = async (ev) => {
    ev.preventDefault();
    if (busy) return;
    error("");
    const { ids, profiles: targets, engine } = edit;
    const value = edit.value.trim(),
      name = edit.name.trim();
    if (
      edit.action !== "delete" &&
      ids.length <= 1 &&
      (!value || !name || !targets.length)
    ) {
      error("请填写名称、内容并选择目标环境");
      return;
    }
    if (edit.action !== "delete" && engine === "url" && value) {
      const urlErr = validateUrl(value);
      if (urlErr) {
        error(urlErr);
        return;
      }
    }
    saveBusy(true);
    try {
      const update = (t) => ({
        ...t,
        ...(name ? { name } : {}),
        ...(engine ? { engine } : {}),
        ...(value ? { value } : {}),
        ...(targets.length ? { profiles: targets } : {}),
      });
      const next =
        edit.action === "delete"
          ? items.filter((t) => !ids.includes(t.id))
          : ids.length
            ? items.map((t) => (ids.includes(t.id) ? update(t) : t))
            : [...items, update({ profiles: [] })];
      replace(await call("saveTasks", next));
      mark([]);
      E(null);
      R(null);
      notify?.(
        edit.action === "delete" ? "已删除所选任务" : "任务已保存",
        "success",
      );
    } catch (e) {
      error(e.message);
    } finally {
      saveBusy(false);
    }
  };

  const execute = async (rows) => {
    if (busy) return;
    E(null);
    stop.current = false;
    error("");
    const queue = rows.flatMap((t) => t.profiles.map((id) => ({ t, id })));
    const results = {
      running: true,
      done: 0,
      total: queue.length,
      failed: [],
      cancelled: false,
    };
    R({ ...results });
    for (const { t, id } of queue) {
      if (stop.current) break;
      try {
        await call("runTask", { task: t.id, profile: id });
      } catch (e) {
        results.failed.push(
          t.name + " · " + (names.get(id) || "环境已删除") + " · " + e.message,
        );
      }
      results.done++;
      R({ ...results });
      if (results.done < queue.length && !stop.current)
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    R({ ...results, running: false, cancelled: results.done < queue.length });
  };

  const filtered = profiles.filter((p) =>
    (p.name + " " + p.group + " " + (p.tags || []).join(" "))
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const batch = edit?.ids.length > 1;
  const fill = (key, v) => E({ ...edit, [key]: v });
  const runs = (
    edit?.ids.length ? items.filter((t) => edit.ids.includes(t.id)) : []
  ).reduce((n, t) => n + t.profiles.length, 0);

  if (!visible) return null;

  return (
    <div className="taskPage">
      <div className="row top">
        <div>
          <h1>批量任务</h1>
          <p>在指定环境批量打开网页或搜索关键词，运行中的环境会直接新建标签页。</p>
        </div>
        <button
          className="primary"
          disabled={!ready || busy || !profiles.length}
          onClick={() => begin()}
        >
          <Plus />
          新建任务
        </button>
      </div>
      {!!items.length && (
        <div className="taskTools row">
          <div className="search">
            <Search />
            <input
              placeholder="搜索任务、关键词、环境"
              value={q}
              onChange={(e) => {
                query(e.target.value);
              }}
            />
          </div>
          <button
            disabled={!selected.length || busy}
            onClick={() => begin(selected)}
          >
            <Pencil />
            批量编辑
          </button>
          <button
            className="dangerGhost"
            disabled={!selected.length || busy}
            onClick={() => begin(selected, "delete")}
            title="删除所选任务"
          >
            <Trash2 />
          </button>
          <button
            className="primary"
            disabled={!selected.length || busy}
            onClick={() => begin(selected, "run")}
          >
            <Play />
            运行所选 · {selected.length}
          </button>
        </div>
      )}
      {report && (
        <div className="taskReport" role="status">
          <div className="row">
            <b>
              {report.running
                ? "正在执行"
                : report.cancelled
                  ? "已停止"
                  : "执行结束"}
            </b>
            <progress max={report.total} value={report.done} />
            {report.done} / {report.total}　成功{" "}
            {report.done - report.failed.length}　失败 {report.failed.length}
            <button
              onClick={() => (report.running ? (stop.current = true) : R(null))}
            >
              {report.running ? (
                <>
                  <Square />
                  停止
                </>
              ) : (
                <X />
              )}
            </button>
          </div>
          {report.failed.map((msg, i) => (
            <small key={i}>{msg}</small>
          ))}
        </div>
      )}
      {!edit && err && <p role="alert">{err}</p>}
      {shown.length ? (
        <div className="taskTableWrap">
          <div className="taskTable">
            <div className="taskLine taskHeading">
              <input
                type="checkbox"
                aria-label="全选当前列表"
                checked={shown.length > 0 && selected.length === shown.length}
                onChange={(e) =>
                  mark(e.target.checked ? shown.map((t) => t.id) : [])
                }
              />
              <span>任务名称</span>
              <span>操作与内容</span>
              <span>目标环境</span>
              <span>操作</span>
            </div>
            {shown.map((t) => (
              <div
                key={t.id}
                className={
                  "taskLine " + (checked.includes(t.id) ? "chosen" : "")
                }
              >
                <input
                  type="checkbox"
                  aria-label={"选择 " + t.name}
                  checked={checked.includes(t.id)}
                  onChange={() => mark(flip(checked, t.id))}
                />
                <b title={t.name}>{t.name}</b>
                <div title={t.value}>
                  <span className="row">
                    {t.engine === "url" ? <Globe2 /> : <Search />}
                    {engines[t.engine]}
                  </span>
                  <small>{t.value}</small>
                </div>
                <div title={label(t)}>
                  {t.profiles.length} 个环境<small>{label(t)}</small>
                </div>
                <div className="row">
                  <button
                    title="编辑任务"
                    disabled={busy}
                    onClick={() => begin([t])}
                  >
                    <Pencil />
                  </button>
                  <button
                    title="运行任务"
                    disabled={busy}
                    onClick={() => begin([t], "run")}
                  >
                    <Play />
                    运行
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="empty">
          <ListChecks size={40} />
          <h3>
            {!ready
              ? "正在读取任务"
              : items.length
                ? "没有匹配的任务"
                : profiles.length
                  ? "创建第一个批量任务"
                  : "请先新建浏览器环境"}
          </h3>
          {!items.length && profiles.length > 0 && (
            <p>配置目标网址与环境列表后，可一键批量打开或定时轮询访问。</p>
          )}
        </div>
      )}
      {edit && (
        <div
          className="shade"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              E(null);
              error("");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              E(null);
              error("");
            }
          }}
        >
          <form className="taskDialog" onSubmit={save}>
            <div className="row">
              <h2>
                {edit.action === "run"
                  ? "运行任务"
                  : edit.action === "delete"
                    ? "删除任务"
                    : batch
                      ? "批量编辑 · " + edit.ids.length
                      : edit.ids.length
                        ? "编辑任务"
                        : "新建任务"}
              </h2>
              <button
                type="button"
                title="关闭"
                onClick={() => {
                  E(null);
                  error("");
                }}
              >
                <X />
              </button>
            </div>
            {edit.action === "run" ? (
              <>
                <p>
                  将在指定环境执行 {runs}{" "}
                  次打开操作。可设置启动间隔以减轻并发负载。
                </p>
                <label>
                  启动间隔
                  <select
                    value={intervalMs}
                    onChange={(e) => setIntervalMs(Number(e.target.value))}
                  >
                    <option value={350}>快速（0.35 秒）</option>
                    <option value={1000}>平稳（1 秒）</option>
                    <option value={2000}>缓速（2 秒）</option>
                    <option value={3500}>防风控错峰（3.5 秒）</option>
                  </select>
                </label>
                <div className="runSummary">
                  {items
                    .filter((t) => edit.ids.includes(t.id))
                    .map((t) => (
                      <div key={t.id}>
                        <b>
                          {t.name} · {engines[t.engine]}
                        </b>
                        <small>{t.value}</small>
                        <small>{label(t)}</small>
                      </div>
                    ))}
                </div>
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    execute(items.filter((t) => edit.ids.includes(t.id)))
                  }
                >
                  <ArrowUpRight />
                  确认运行
                </button>
              </>
            ) : edit.action === "delete" ? (
              <>
                <p>删除所选 {edit.ids.length} 个任务？已打开的标签页会保留。</p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={() => {
                      E(null);
                      error("");
                    }}
                  >
                    取消
                  </button>
                  <button className="danger" disabled={busy}>
                    确认删除
                  </button>
                </div>
              </>
            ) : (
              <>
                {!batch && (
                  <label>
                    任务名称
                    <input
                      required
                      autoFocus
                      value={edit.name}
                      onChange={(e) => fill("name", e.target.value)}
                      placeholder="例如，每日店铺巡检"
                    />
                  </label>
                )}
                <label>
                  操作
                  <select
                    value={edit.engine}
                    onChange={(e) => fill("engine", e.target.value)}
                  >
                    {batch && <option value="">保持原操作</option>}
                    {Object.entries(engines).map(([v, n]) => (
                      <option key={v} value={v}>
                        {v === "url" ? n : n + " 搜索"}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {edit.engine === "url"
                    ? "完整网址"
                    : edit.engine
                      ? "搜索关键词"
                      : "网址或关键词"}
                  <input
                    required={!batch}
                    value={edit.value}
                    onChange={(e) => fill("value", e.target.value)}
                    placeholder={
                      batch
                        ? "留空保持原内容"
                        : edit.engine === "url"
                          ? "https://example.com"
                          : "输入要搜索的内容"
                    }
                  />
                </label>
                <div className="row">
                  目标环境 · {edit.profiles.length}
                  <button
                    type="button"
                    onClick={() =>
                      fill("profiles", [
                        ...new Set([
                          ...edit.profiles,
                          ...filtered.map((p) => p.id),
                        ]),
                      ])
                    }
                  >
                    全选筛选结果
                  </button>
                  <button type="button" onClick={() => fill("profiles", [])}>
                    清空
                  </button>
                </div>
                <input
                  placeholder="查找环境、分组或标签"
                  value={search}
                  onChange={(e) => S(e.target.value)}
                />
                <div className="taskTargets">
                  {filtered.map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={edit.profiles.includes(p.id)}
                        onChange={() =>
                          fill("profiles", flip(edit.profiles, p.id))
                        }
                      />
                      {p.name}
                      <small>
                        {p.group} {active.includes(p.id) ? "运行中" : ""}
                      </small>
                    </label>
                  ))}
                  {!filtered.length && <small>无匹配环境</small>}
                </div>
                <small>
                  {batch ? "未选择环境时保留原绑定，选择后将统一替换。" : ""}
                  任务仅保存在本机，请勿在链接中粘贴密码或敏感令牌。
                </small>
                <button
                  className="primary"
                  disabled={busy || (!batch && !edit.profiles.length)}
                >
                  <Check />
                  保存任务
                </button>
              </>
            )}
            {err && <p role="alert">{err}</p>}
          </form>
        </div>
      )}
    </div>
  );
}
