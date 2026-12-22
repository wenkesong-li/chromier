import React, { useState, useEffect } from "react";
import {
  Puzzle,
  Braces,
  FolderPlus,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Search,
  CheckCircle2,
  X,
  LockKeyhole,
  Loader2,
} from "lucide-react";

const riskLabel: Record<string, { text: string; cls: string }> = {
  high: { text: "高敏感权限", cls: "riskHigh" },
  medium: { text: "中等权限", cls: "riskMid" },
  low: { text: "低风险权限", cls: "riskLow" },
};

export function Addons({ data, call, ask }: any) {
  const [catalog, setCatalog] = useState<any>(),
    [current, select] = useState("scripts"),
    [ids, pick] = useState<string[]>([]),
    [filter, search] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, status] = useState(""),
    [error, fail] = useState("");
  const refresh = async () => setCatalog(await call("addons"));
  useEffect(() => {
    refresh().catch((e) => fail(e.message));
  }, []);
  const list = [
    {
      id: "scripts",
      name: "脚本书签",
      version: "JavaScript",
      enabled: catalog?.scripts || [],
      access: [],
      risk: "",
    },
    ...(catalog?.extensions || []),
  ];
  const item = list.find((x) => x.id === current) || list[0],
    scripts = item.id === "scripts";
  const locked = (p) =>
    data.active.includes(p.id) || data.opening.includes(p.id);
  const available = (p) => p.engine === "embedded" && !locked(p);
  const rows = data.profiles.filter((p) =>
    (p.name + " " + p.group + " " + (p.tags || []).join(" "))
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const targets = rows.filter(available);
  const selected = targets.filter((p) => ids.includes(p.id));
  const enabled = (p) => item.enabled.includes(p.id);

  const change = async (op, a, msg) => {
    setBusy(true);
    status("");
    fail("");
    try {
      const result = await call(op, a);
      if (result) {
        if (op === "installAddon") select(result);
        if (op === "removeAddon") select("scripts");
        pick([]);
        search("");
        status(msg);
      }
    } catch (e) {
      fail(e.message);
    } finally {
      try {
        await refresh();
      } catch (e) {
        fail(e.message);
      }
      setBusy(false);
    }
  };

  function apply(on: boolean) {
    const chosen = selected.filter((p) => enabled(p) !== on);
    const action = on ? "启用" : "停用";
    const payload = {
      id: item.id,
      enabled: on,
      profiles: chosen.map((p) => p.id),
    };
    const submit = () =>
      change(
        "setAddon",
        payload,
        "已为 " + chosen.length + " 个环境" + action + "「" + item.name + "」",
      );
    if (on)
      ask(
        "在 " +
          chosen.length +
          " 个环境中启用「" +
          item.name +
          "」？" +
          chosen.map((p) => p.name).join("、") +
          "。" +
          (scripts
            ? "脚本可读取和修改当前页面，每次运行前仍会展示敏感操作提醒并逐次确认。"
            : "扩展可能自动读取和修改网页，请确认来源可信并检查权限。"),
        submit,
      );
    else submit();
  }

  const blocked = data.profiles.some((p) => locked(p) && enabled(p));
  const risk = !scripts ? riskLabel[item.risk] : null;

  return (
    <div className="addons">
      <div className="row top">
        <div>
          <h1>扩展管理</h1>
          <p>
            为内嵌 Chromium 单独或批量分配本地扩展。已自动拦截会破坏代理与调试隔离的冲突权限。
          </p>
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            change("installAddon", null, "已添加扩展，检查权限后选择环境启用。")
          }
        >
          <FolderPlus />
          加载本地扩展
        </button>
      </div>
      {(busy || error || notice) && (
        <div
          role={error ? "alert" : "status"}
          className={"addonNotice" + (error ? " isError" : "")}
        >
          {busy ? "正在处理…" : error || notice}
        </div>
      )}
      {!catalog ? (
        <div className="empty">
          <Loader2 size={32} className="spin" />
          <h3>正在读取扩展清单…</h3>
        </div>
      ) : (
        <div className="addonLayout">
          <div className="addonList">
            <small>功能与扩展 · {list.length}</small>
            {list.map((x) => (
              <button
                key={x.id}
                className={x.id === current ? "picked" : ""}
                onClick={() => {
                  select(x.id);
                  pick([]);
                  status("");
                  fail("");
                  search("");
                }}
                disabled={busy}
              >
                {x.id === "scripts" ? <Braces /> : <Puzzle />}
                <span>
                  {x.name}
                  <small>
                    {x.version} · 已启用 {x.enabled.length}
                  </small>
                </span>
              </button>
            ))}
            <p>
              选择含 manifest.json 的可信目录。添加后默认停用，安全策略会自动拒绝含
              proxy / privacy / debugger / nativeMessaging 权限的扩展。
            </p>
          </div>
          <div className="accessPane">
            <div className="row">
              <b className="grow">{item.name}</b>
              {risk && (
                <span className={"riskBadge " + risk.cls}>
                  <ShieldAlert size={13} />
                  {risk.text}
                </span>
              )}
              {!scripts && (
                <button
                  className="removeExt"
                  disabled={blocked || busy}
                  title={
                    blocked ? "先关闭已启用该扩展的环境" : "移除工作区副本"
                  }
                  onClick={() =>
                    ask(
                      "从所有环境卸载「" +
                        item.name +
                        "」？将删除工作区中的扩展副本，保留原始目录。",
                      () =>
                        change("removeAddon", { id: item.id }, "已卸载扩展"),
                      { danger: true, confirmText: "确认卸载" },
                    )
                  }
                >
                  <Trash2 />
                  卸载
                </button>
              )}
            </div>
            {scripts ? (
              <p>
                导入或收藏脚本不会自动执行。启用后，点击脚本书签将扫描潜在敏感操作并由你逐次确认运行。
              </p>
            ) : (
              <div className="accessNote">
                声明的权限和匹配范围
                <div>
                  {item.access.length
                    ? item.access.map((t) => <code key={t}>{t}</code>)
                    : "清单未列出权限或匹配项"}
                </div>
              </div>
            )}
            <div className="row addonSearch">
              <Search />
              <input
                placeholder="搜索环境名称、分组或标签"
                value={filter}
                onChange={(e) => {
                  search(e.target.value);
                  pick([]);
                }}
              />
              {filter && (
                <button
                  aria-label="清空搜索"
                  onClick={() => {
                    search("");
                    pick([]);
                  }}
                >
                  <X />
                </button>
              )}
            </div>
            <div className="row addonTools">
              <label className="row grow">
                <input
                  type="checkbox"
                  disabled={!targets.length || busy}
                  checked={
                    !!targets.length && selected.length === targets.length
                  }
                  onChange={(e) =>
                    pick(e.target.checked ? targets.map((p) => p.id) : [])
                  }
                />{" "}
                {selected.length ? "已选 " + selected.length : "全选可用"}
              </label>
              <button
                disabled={busy || !selected.some(enabled)}
                onClick={() => apply(false)}
              >
                停用
              </button>
              <button
                className="primary"
                disabled={busy || !selected.some((p) => !enabled(p))}
                onClick={() => apply(true)}
              >
                <ShieldCheck />
                启用
              </button>
            </div>
            {!rows.length && (
              <p>
                没有匹配的环境。请在「浏览器环境」中创建内嵌空间或调整搜索词。
              </p>
            )}
            {rows.map((p) => (
              <label className="addonTarget row" key={p.id}>
                <input
                  type="checkbox"
                  disabled={!available(p) || busy}
                  checked={available(p) && ids.includes(p.id)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...ids, p.id]
                        : ids.filter((id) => id !== p.id),
                    )
                  }
                />
                <span className="grow">
                  {p.name}
                  <small>
                    {p.group || "未分组"} ·{" "}
                    {p.engine === "embedded" ? "Chromium" : "Chrome"}
                  </small>
                </span>
                {!available(p) ? (
                  <small className="row">
                    <LockKeyhole />
                    {p.engine === "chrome" ? "本机管理" : "请先关闭"}
                  </small>
                ) : enabled(p) ? (
                  <span className="row addonOn">
                    <CheckCircle2 />
                    已启用
                  </span>
                ) : (
                  <small>未启用</small>
                )}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
