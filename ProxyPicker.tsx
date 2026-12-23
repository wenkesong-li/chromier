import React, {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  Search,
  X,
  ArrowDown,
  ArrowUp,
  Signal,
  ShieldCheck,
} from "lucide-react";

type Entry = {
  id: string;
  name: string;
  summary: string;
  search: string;
  delay: number | null;
  score: number | null;
  timing: string;
  rating: string;
  hint: string;
  boundCount: number;
  special?: boolean;
};
const normalize = (s: string) => s.normalize("NFKC").toLocaleLowerCase().trim();
const keep: Entry = {
  id: "@keep",
  name: "保持原有绑定",
  summary: "",
  search: "保持原有绑定",
  special: true,
  delay: null,
  score: null,
  timing: "",
  rating: "",
  boundCount: 0,
  hint: "恢复每个空间当前使用的代理",
};
const rowHeight = 50;
type Catalog = { entries: Entry[]; byId: Map<string, Entry> };

export function proxyCatalog(
  feeds: any[],
  directAudit: any,
  tcp: Record<string, string>,
  states: Record<string, string>,
  locationOf: (a: any) => string,
  usageMap?: Map<string, string[]>,
): Catalog {
  function entry(node: any, source: string, direct = false): Entry {
    const a = node.audit;
    const name = direct ? "直连（不使用代理）" : node.name;
    const proto = direct ? "" : (node.type || "").toUpperCase();
    const location = a && !a.error ? locationOf(a) : "";
    const bound = direct ? [] : usageMap?.get(node.id) || [];
    const summary = [
      source,
      proto,
      location,
      bound.length ? `已绑定 ${bound.length} 环境` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const search = normalize(
      [
        name,
        source,
        proto,
        node.host,
        location,
        a?.country,
        a?.code,
        a?.city,
        a?.region,
        a?.ip,
        a?.network,
        a?.asn,
      ].join(" "),
    );
    const https = Number.isFinite(a?.latency);
    const raw = tcp[node.id];
    const parsedRaw =
      raw && /^\d+ ms$/.test(raw) ? Number.parseInt(raw, 10) : null;
    const savedTcp =
      Number.isFinite(a?.tcpMs) && a.tcpMs >= 0 ? a.tcpMs : null;
    const fallback = parsedRaw ?? savedTcp;
    const delay = https ? a.latency : fallback;
    const timing = https
      ? delay + " ms"
      : raw
        ? "TCP " + raw
        : savedTcp != null
          ? "TCP " + savedTcp + " ms"
          : a?.tcpMs === -1
            ? "TCP 超时"
            : "未测速";
    const score = Number.isFinite(a?.score) ? a.score : null;
    const rating =
      states[direct ? "@direct" : node.id] ||
      (score != null
        ? score + " 分"
        : a?.error
          ? "检测失败"
          : a?.mismatch
            ? "多出口"
            : a
              ? "数据不足"
              : "未评分");
    const hint = [
      name,
      summary,
      https ? "HTTPS 请求中位数 " + timing : timing,
      rating,
      bound.length ? "当前使用环境：" + bound.join("、") : "",
      a?.time && new Date(a.time).toLocaleString("zh-CN"),
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id: direct ? "" : node.id,
      name,
      summary,
      search,
      delay,
      score,
      timing,
      rating,
      hint,
      boundCount: bound.length,
      special: direct,
    };
  }
  const entries = [
    entry({ audit: directAudit }, "", true),
    ...feeds.flatMap((f) => f.nodes.map((n) => entry(n, f.name))),
  ];
  return { entries, byId: new Map(entries.map((n) => [n.id, n])) };
}

function Metrics({ item }: { item: Entry }) {
  if (!item.timing) return null;
  const color =
    item.score == null
      ? ""
      : item.score >= 80
        ? "high"
        : item.score >= 50
          ? "mid"
          : "low";
  return (
    <>
      <span className="choiceTiming">{item.timing}</span>
      <span className={"routeScore " + color}>{item.rating}</span>
    </>
  );
}

type Props = {
  catalog: Catalog;
  value: string;
  onChange: (v: string) => void;
  label: string;
  unified?: boolean;
};

export function ProxyPicker(props: Props) {
  const { catalog, value, label, onChange } = props;
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const selected = value === "@keep" ? keep : catalog.byId.get(value);
  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <button
        type="button"
        className="choiceButton"
        ref={trigger}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={selected?.hint || label}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="choiceName">
          {selected?.name || (value === "@custom" ? "逐个设置" : "节点已失效")}
        </span>
        {selected && <Metrics item={selected} />}
        <ChevronDown />
      </button>
      {open &&
        trigger.current &&
        createPortal(
          <ChoiceList
            {...props}
            anchor={trigger.current}
            id={id}
            close={close}
            onChange={(v) => {
              onChange(v);
              close(true);
            }}
          />,
          trigger.current.closest(".shell")!,
        )}
    </>
  );
}

type Sort = "score" | "delay" | "unused" | "";
function ChoiceList({
  catalog,
  value,
  label,
  unified,
  onChange,
  anchor,
  id,
  close,
}: Props & {
  anchor: HTMLButtonElement;
  id: string;
  close: (restore?: boolean) => void;
}) {
  const [q, query] = useState("");
  const [sort, order] = useState<Sort>("");
  const [cursor, move] = useState<string | null>(null);
  const [offset, scroll] = useState(0);
  const panel = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const words = normalize(q).split(/\s+/).filter(Boolean);
    const rows = (
      unified ? [keep, ...catalog.entries] : catalog.entries
    ).filter((n) => words.every((w) => n.search.includes(w)));
    if (sort)
      rows.sort((a, b) => {
        if (a.special || b.special)
          return Number(!!b.special) - Number(!!a.special);
        if (sort === "unused") return a.boundCount - b.boundCount;
        const left = a[sort],
          right = b[sort];
        if (left == null || right == null)
          return Number(left == null) - Number(right == null);
        return sort === "score" ? right - left : left - right;
      });
    return rows;
  }, [q, sort, catalog, unified]);

  const active = Math.max(
    0,
    matches.findIndex((n) => n.id === (cursor ?? (q || sort ? null : value))),
  );
  const count = matches.filter((n) => !n.special).length;

  useLayoutEffect(() => {
    const box = panel.current!;
    const position = () => {
      const r = anchor.getBoundingClientRect();
      const width = Math.min(Math.max(510, r.width), innerWidth - 24);
      const above = r.top - 16,
        below = innerHeight - r.bottom - 16;
      const down = below >= 335 || below >= above;
      Object.assign(box.style, {
        width: width + "px",
        left:
          Math.max(12, Math.min(r.right - width, innerWidth - width - 12)) +
          "px",
        maxHeight: Math.min(390, down ? below : above) + "px",
        top: down ? r.bottom + 5 + "px" : "auto",
        bottom: down ? "auto" : innerHeight - r.top + 5 + "px",
      });
    };
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!box.contains(t) && !anchor.contains(t)) close();
    };
    const scrolled = (e: Event) => {
      if ((e.target as HTMLElement)?.contains?.(anchor)) position();
    };
    position();
    input.current?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", position);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", position);
    };
  }, [anchor]);

  useLayoutEffect(() => {
    const el = list.current!;
    const top = active * rowHeight;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = top + rowHeight - el.clientHeight;
    scroll(el.scrollTop);
  }, [active, q, sort, matches.length]);

  function changeSearch(v: string) {
    query(v);
    move(null);
  }
  function reorder(key: Sort) {
    order(key === sort ? "" : key);
    move(null);
    input.current?.focus({ preventScroll: true });
  }

  const first = Math.max(0, Math.floor(offset / rowHeight) - 4);
  const limit = first + 18;
  return (
    <div
      className="choicePanel"
      ref={panel}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape") {
          e.preventDefault();
          close(true);
          return;
        }
        if (e.target !== input.current) return;
        if (e.key === "Enter") {
          e.preventDefault();
          if (matches[active]) onChange(matches[active].id);
          return;
        }
        if (["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(e.key)) {
          e.preventDefault();
          const delta =
            (e.key.startsWith("Page") ? 5 : 1) *
            (e.key.endsWith("Down") ? 1 : -1);
          const next =
            matches[Math.min(matches.length - 1, Math.max(0, active + delta))];
          if (next) move(next.id);
        }
      }}
    >
      <div className="choiceQuery">
        <Search />
        <input
          ref={input}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={id}
          aria-label={"搜索" + label}
          aria-activedescendant={
            matches[active] && active >= first && active < limit
              ? id + "-" + active
              : undefined
          }
          placeholder="搜索节点、订阅、地区、协议、域名或 IP"
          value={q}
          onChange={(e) => changeSearch(e.target.value)}
        />
        {q && (
          <button
            type="button"
            aria-label="清空搜索"
            onClick={() => {
              changeSearch("");
              input.current?.focus();
            }}
          >
            <X />
          </button>
        )}
      </div>
      <div className="choiceHead">
        <span aria-live="polite">节点 · {count}</span>
        <button
          type="button"
          title="优先显示未绑定的独立节点（防关联）"
          aria-pressed={sort === "unused"}
          onClick={() => reorder("unused")}
        >
          空闲优先
        </button>
        <button
          type="button"
          title="按延迟从低到高排序，再点恢复"
          aria-pressed={sort === "delay"}
          onClick={() => reorder("delay")}
        >
          {sort === "delay" ? <ArrowUp /> : <Signal />}延迟
        </button>
        <button
          type="button"
          title="按纯净度从高到低排序，再点恢复"
          aria-pressed={sort === "score"}
          onClick={() => reorder("score")}
        >
          {sort === "score" ? <ArrowDown /> : <ShieldCheck />}评分
        </button>
      </div>
      <div
        className="choiceList"
        ref={list}
        id={id}
        role="listbox"
        aria-label={label}
        onScroll={(e) => scroll(e.currentTarget.scrollTop)}
      >
        {!matches.length && (
          <div className="choiceEmpty">未找到匹配节点，试试其他关键词</div>
        )}
        <div
          style={{ height: matches.length * rowHeight, position: "relative" }}
        >
          {matches.slice(first, limit).map((item, i) => {
            const index = i + first;
            return (
              <div
                role="option"
                aria-selected={item.id === value}
                aria-posinset={index + 1}
                aria-setsize={matches.length}
                key={item.id}
                id={id + "-" + index}
                title={item.hint}
                className={"choiceRow " + (active === index ? "highlight" : "")}
                style={{ top: index * rowHeight, height: rowHeight }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChange(item.id)}
              >
                <div className="choiceLabel">
                  <span>{item.name}</span>
                  {item.summary && <small>{item.summary}</small>}
                </div>
                <Metrics item={item} />
                {item.id === value && <Check />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
