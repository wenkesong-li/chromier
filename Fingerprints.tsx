import React, { useEffect, useRef, useState } from "react";
import {
  Fingerprint,
  Search,
  ScanLine,
  Play,
  Square,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  RotateCw,
  Globe2,
} from "lucide-react";
import { evaluatePrivacy, resolveProbe } from "./privacyReport";

type Report = ReturnType<typeof evaluatePrivacy>;
type Item = {
  signature: string;
  report?: Report;
  stage?: string;
  error?: string;
};
const severity = (score: number | null) =>
  score === null ? "" : score >= 85 ? "good" : score >= 65 ? "fair" : "warn";
function Result({ report: r }: { report: Report }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className="fpOverview">
        <div className={"fpDial " + severity(r.score)}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="43" />
            <circle
              cx="50"
              cy="50"
              r="43"
              pathLength={100}
              strokeDasharray={(r.score || 0) + " 100"}
            />
          </svg>
          <strong>{r.score ?? "—"}</strong>
          <small>隐私评分</small>
        </div>
        <div className="fpMeters">
          {r.groups
            .filter((g) => g.items.some((i) => i.points))
            .map((g) => (
              <div key={g.title}>
                <span>{g.title}</span>
                <meter
                  min="0"
                  max={g.measured || 1}
                  value={g.earned}
                  aria-label={g.title}
                />
                <span>
                  {g.earned} / {g.measured}
                </span>
              </div>
            ))}
        </div>
      </div>
      {r.note && <div className="fpNote">{r.note}</div>}
      <div className="fpExplain">
        <details>
          <summary>覆盖 {r.measured}% 权重，如何计分？</summary>
          <p>
            存储隔离与参数一致性各 32 分，信息暴露 20 分，WebRTC 16
            分。通过得满分，有差异或暴露则该项得零分。按已测权重折算到 100
            分，覆盖低于 75% 暂不评分。
          </p>
          <p>
            Worker 按主语言比较。地区、DNT
            和网络可达性只作参考。评分只反映这些本地检查，不代表匿名程度或网站信任度。IP
            纯净度独立计算。
          </p>
        </details>
        <button aria-pressed={all} onClick={() => setAll(!all)}>
          {all ? "仅看关注项" : "查看全部"}
          <ChevronRight />
        </button>
      </div>
      {r.groups.map((g, i) => {
        const entries = g.items.filter(
          (v) =>
            all ||
            v.ok === false ||
            (v.points > 0 && v.ok == null) ||
            (r.network && !v.points && (i === 3 || i === 4)),
        );
        if (!entries.length) return null;
        return (
          <div className="fpGroup" key={g.title}>
            <h3>{g.title}</h3>
            {entries.map((row) => (
              <div className="fpReading" key={row.label}>
                <span>{row.label}</span>
                <span>{row.value}</span>
                {row.ok === false ? (
                  <b className="warn">−{row.points}</b>
                ) : row.ok ? (
                  <CheckCircle2 className="good" aria-label="通过" />
                ) : (
                  <small>{row.points ? "未测" : "参考"}</small>
                )}
              </div>
            ))}
          </div>
        );
      })}
      {!all && !r.issues.length && r.measured === 100 && (
        <p className="fpClear">
          <ShieldCheck />
          已计分的检查均通过
        </p>
      )}
      <p className="fpFine">
        相同本机地址下使用两份临时数据核对读写。WebRTC
        只收集本地主机候选，未使用外部
        STUN。联网结果来自空间的网络配置，无法排除 DNS 或 IPv6 泄漏。
      </p>
    </>
  );
}
export function Fingerprints({
  profiles,
  visible,
  call,
  selection,
  active,
  edit,
}: any) {
  const [q, search] = useState("");
  const [checked, mark] = useState<string[]>([]);
  const [id, focus] = useState("");
  const [online, connect] = useState(false);
  const [results, setResults] = useState<Record<string, Item>>({});
  const [progress, show] = useState<any>();
  const stop = useRef(false),
    running = useRef(false);
  useEffect(() => {
    if (selection?.length && !running.current) {
      mark(selection);
      focus(selection[0]);
      search("");
    }
  }, [selection]);
  const shown = profiles.filter((p) =>
    [p.group, p.name, p.engine]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const current =
    shown.find((p) => p.id === id) ||
    shown[0] ||
    profiles.find((p) => p.id === id) ||
    profiles[0];
  const selected = profiles.filter((p) => checked.includes(p.id));
  const targets = selected.length ? selected : shown;
  const all = shown.length > 0 && shown.every((p) => checked.includes(p.id));
  const busy = progress?.busy;
  const update = (id: string, item: Item) =>
    setResults((old) => ({ ...old, [id]: item }));
  async function scan(rows: any[]) {
    if (running.current || !rows.length) return;
    running.current = true;
    stop.current = false;
    let done = 0,
      failed = 0;
    focus(rows[0].id);
    const queue = rows.slice();
    const tick = () => show({ busy: true, done, failed, total: rows.length });
    tick();
    try {
      while (queue.length && !stop.current) {
        const p = queue.shift();
        const signature = JSON.stringify(p);
        const params = { id: p.id, proxy: p.proxy || "" };
        try {
          let network;
          if (online) {
            update(p.id, { signature, stage: "核对出口" });
            try {
              network = await call("privacyRoute", params);
            } catch (e) {
              network = { error: e.message || "出口检测失败" };
            }
          }
          if (stop.current) {
            update(p.id, { signature, stage: "已停止" });
            break;
          }
          const { region } = resolveProbe(p, network);
          update(p.id, { signature, stage: "检测中" });
          const data = await call("fingerprint", {
            ...params,
            region: { zone: region.zone, lang: region.lang },
          });
          const report = evaluatePrivacy(p, data, network);
          update(p.id, { signature, report });
        } catch (e) {
          failed++;
          update(p.id, { signature, error: e.message || "无法完成检测" });
        }
        done++;
        tick();
      }
    } finally {
      show({
        busy: false,
        done,
        failed,
        total: rows.length,
        stopped: done < rows.length,
      });
      running.current = false;
    }
  }
  if (!visible) return null;
  const item = current && results[current.id];
  const stale = item && item.signature !== JSON.stringify(current);
  const r = item?.report;
  const comparable = targets.filter(
    (p) =>
      results[p.id]?.report && results[p.id].signature === JSON.stringify(p),
  );
  return (
    <div className="fp">
      <div className="row fpHead">
        <h1>指纹检测中心</h1>
        <label title="通过各空间的网络配置查询出口。直连空间使用本机出口。">
          <input
            type="checkbox"
            disabled={busy}
            checked={online}
            onChange={(e) => connect(e.target.checked)}
          />
          联网核对出口
        </label>
        {busy ? (
          <button
            className="primary"
            disabled={progress.stopping}
            onClick={() => {
              stop.current = true;
              show({ ...progress, stopping: true });
            }}
          >
            <Square />
            {progress.stopping ? "当前项完成后停止" : "停止批量"}
          </button>
        ) : (
          <button
            className="primary"
            onClick={() => scan(targets)}
            disabled={!targets.length}
          >
            <ScanLine />
            {selected.length
              ? "检测已选"
              : q
                ? "检测筛选结果"
                : "检测全部"} · {targets.length}
          </button>
        )}
      </div>
      <p className="fpIntro">
        使用临时空间检测，不访问原有登录数据。报告只保留在本次会话。
      </p>
      {online && (
        <div className="fpNote">
          <Globe2 />
          将通过各空间出口请求 IPQuery、ipwho.is、IP2Location 和
          ipify。直连时使用本机网络，不上传本地检测结果。
        </div>
      )}
      {progress && (
        <div className="fpProgress" role="status">
          <span>
            {busy ? "检测中" : progress.stopped ? "已停止" : "检测完成"}
            {"　"}
            {progress.done} / {progress.total}
          </span>
          <progress max={progress.total} value={progress.done} />
          <span>{progress.failed ? "失败 " + progress.failed : ""}</span>
        </div>
      )}
      {comparable.length >= 2 && (
        <details className="fpCompare">
          <summary>横向对比 {comparable.length} 个空间的分项得分</summary>
          <div>
            <table>
              <thead>
                <tr>
                  <th>空间</th>
                  <th>隐私评分</th>
                  <th>存储隔离</th>
                  <th>参数一致性</th>
                  <th>信息暴露</th>
                  <th>网络隐私</th>
                </tr>
              </thead>
              <tbody>
                {comparable.map((p) => {
                  const data = results[p.id].report!;
                  return (
                    <tr key={p.id}>
                      <td>
                        <button onClick={() => focus(p.id)} title={p.name}>
                          {p.name}
                        </button>
                      </td>
                      <td className={severity(data.score)}>
                        {data.score ?? "—"}
                      </td>
                      {data.groups
                        .filter((g) => g.items.some((x) => x.points))
                        .map((g) => (
                          <td key={g.title}>
                            {g.measured
                              ? g.earned + " / " + g.measured
                              : "未测"}
                          </td>
                        ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {!profiles.length ? (
        <p className="fpFine">请先在浏览器环境中新建空间。</p>
      ) : (
        <div className="fpPanels">
          <div className="fpList">
            <div className="fpSearch">
              <Search />
              <input
                aria-label="搜索空间或分组"
                placeholder="搜索空间或分组"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <div className="fpAll">
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  disabled={busy || !shown.length}
                  onChange={() =>
                    mark(
                      all
                        ? checked.filter((x) => !shown.some((p) => p.id === x))
                        : Array.from(
                            new Set([...checked, ...shown.map((p) => p.id)]),
                          ),
                    )
                  }
                />
                全选当前
              </label>
              {!!selected.length && (
                <button disabled={busy} onClick={() => mark([])}>
                  清除 {selected.length}
                </button>
              )}
            </div>
            <div className="fpRows">
              {!shown.length && <p>没有匹配的空间</p>}
              {shown.map((p) => {
                const x = results[p.id],
                  changed = x && x.signature !== JSON.stringify(p);
                const score = x?.report?.score;
                return (
                  <div
                    className={"fpRow" + (current.id === p.id ? " active" : "")}
                    key={p.id}
                  >
                    <input
                      type="checkbox"
                      aria-label={"勾选 " + p.name}
                      checked={checked.includes(p.id)}
                      disabled={busy}
                      onChange={(e) =>
                        mark(
                          e.target.checked
                            ? [...checked, p.id]
                            : checked.filter((id) => id !== p.id),
                        )
                      }
                    />
                    <button
                      onClick={() => focus(p.id)}
                      aria-pressed={current.id === p.id}
                    >
                      <span>
                        <b>{p.name}</b>
                        <small>
                          {p.engine === "chrome"
                            ? "Chrome"
                            : p.device || "Chromium"}{" "}
                          · {p.proxy ? "代理" : "直连"}
                        </small>
                      </span>
                      <strong
                        className={changed ? "" : severity(score ?? null)}
                      >
                        {changed
                          ? "已更改"
                          : x?.error
                            ? "失败"
                            : (x?.stage ??
                              (score != null
                                ? score + " 分"
                                : x
                                  ? "待复测"
                                  : "—"))}
                      </strong>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="fpReport">
            <div className="fpTitle">
              <div>
                <b>{current.name}</b>
                <small>
                  {current.engine === "chrome"
                    ? "本机 Chrome 无头检测，界面参数可能不同"
                    : "内嵌 Chromium 临时空间"}
                  {r && " · " + new Date(r.time).toLocaleTimeString()}
                </small>
              </div>
              <button disabled={busy} onClick={() => scan([current])}>
                {r ? <RotateCw /> : <Play />}
                {r ? "重新检测" : "单独检测"}
              </button>
            </div>
            {current.engine === "embedded" && (
              <div className="fpSettings">
                <ShieldCheck />
                {current.strict
                  ? "增强隐私"
                  : current.privacy
                    ? "限制 WebRTC"
                    : "默认隐私"}
                {Object.values(current.hardware || {}).some(Boolean) && (
                  <span>
                    限制读取 ·{" "}
                    {[
                      current.hardware.cpu && "CPU",
                      current.hardware.ram && "内存",
                      current.hardware.gpu && "图形",
                    ]
                      .filter(Boolean)
                      .join(" / ")}
                  </span>
                )}
                <button
                  disabled={busy || active.includes(current.id)}
                  onClick={() => edit(current)}
                >
                  {active.includes(current.id)
                    ? "关闭空间后可编辑"
                    : "编辑设置"}
                </button>
              </div>
            )}
            {stale && (
              <div className="fpNote">
                空间设置已更改，以下为旧结果，请重新检测。
              </div>
            )}
            {r ? (
              <Result report={r} key={current.id + r.time} />
            ) : (
              <div className="fpEmpty">
                {item?.error ? <AlertCircle /> : <Fingerprint />}
                <b>{item?.error || item?.stage || "查看网页能读取的信息"}</b>
                <p>
                  {item?.error
                    ? "请检查浏览器是否可用，或稍后重新检测。"
                    : busy
                      ? "检测时会短暂启动独立的浏览器进程。"
                      : "检测存储隔离、参数一致性、硬件信息暴露和 WebRTC，按实际结果计算隐私评分。"}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
