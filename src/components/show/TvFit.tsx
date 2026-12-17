import { useEffect, useState } from "react";
import { tvFrame } from "@/lib/tv-frame";
const margins = [2, 5, 8, 0];
const key = "drop:tv-margin-v1";
export function TvFit({solo=false}:{solo?:boolean}={}) {
  const [margin, set] = useState(2);
  useEffect(() => {
    try {
      const m = Number(localStorage.getItem(key) ?? 2);
      if (margins.includes(m)) set(m);
    } catch {}
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const view = window.visualViewport;
    let raf = 0;
    function resize() {
      const width = view?.width || window.innerWidth,
        height = view?.height || window.innerHeight;
      if (!solo && (width <= height || width < 480)) {
        root.removeAttribute("data-tv-stage");
        return;
      }
      const vertical=width<=height
      const stageW=solo&&!vertical?width*.55:width
      const stageH=solo&&vertical?Math.min(width*9/16,height*.31):height
      const { x, y, scale } = tvFrame(stageW, stageH, solo?0:margin);
      if(solo){
        root.style.setProperty("--controller-top",vertical?stageH+"px":"0px")
        root.style.setProperty("--controller-left",vertical?"0px":stageW+"px")
      }
      root.style.setProperty(
        "--tv-placement",
        "translate(" +
          (x + (view?.offsetLeft || 0)) +
          "px," +
          (y + (view?.offsetTop || 0)) +
          "px) scale(" +
          scale +
          ")",
      );
      root.setAttribute("data-tv-stage", "on");
      fitLines();
    }
    function queue() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(resize);
    }
    resize();
    const stage = document.querySelector("main.transmission");
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            r.addedNodes.length &&
            [...r.addedNodes].some(
              (n) =>
                n instanceof HTMLElement &&
                (n.matches(".quiz,.answer-cut,.broadcast,h1,h2,img") ||
                  n.querySelector(".quiz,.broadcast,.answer-cut")),
            ),
        )
      )
        queue();
    });
    if (stage) observer.observe(stage, { childList: true, subtree: true });
    document.fonts?.ready.then(() => {
      if (active) queue();
    });
    let active = true;
    const bindings: [EventTarget, string][] = [
      [window, "resize"],
      [window, "orientationchange"],
      [window, "pageshow"],
      [document, "fullscreenchange"],
      [document, "webkitfullscreenchange"],
    ];
    if (stage) {
      stage.addEventListener("load", queue, true);
    }
    if (view) bindings.push([view, "resize"], [view, "scroll"]);
    for (const [target, name] of bindings) target.addEventListener(name, queue);
    return () => {
      active = false;
      observer.disconnect();
      stage?.removeEventListener("load", queue, true);
      cancelAnimationFrame(raf);
      for (const [target, name] of bindings)
        target.removeEventListener(name, queue);
      root.removeAttribute("data-tv-stage");
      root.style.removeProperty("--tv-placement");
    };
  }, [margin,solo]);
  if(solo)return null;
  return (
    <button
      type="button"
      className="tv-fit"
      title="Adjust space around the TV edges"
      onClick={() => {
        const next = margins[(margins.indexOf(margin) + 1) % margins.length];
        set(next);
        try {
          localStorage.setItem(key, String(next));
        } catch {}
      }}
    >
      TV fit · {margin === 0 ? "Full" : margin === 2 ? "Auto" : margin + "%"}
    </button>
  );
}

// Read only untransformed layout sizes. Recalculate on new content, never on every timer tick.
function fitLines() {
  if (!document.documentElement.hasAttribute("data-tv-stage")) return;
  function fit(node: HTMLElement, budget: number) {
    if (!node.clientWidth || budget <= 0) return;
    node.style.removeProperty("font-size");
    let high = Math.floor(parseFloat(getComputedStyle(node).fontSize)),
      low = 16;
    if (node.scrollHeight <= budget && node.scrollWidth <= node.clientWidth + 1)
      return;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      node.style.fontSize = mid + "px";
      if (
        node.scrollHeight <= budget &&
        node.scrollWidth <= node.clientWidth + 1
      )
        low = mid;
      else high = mid - 1;
    }
    node.style.fontSize = low + "px";
  }
  document
    .querySelectorAll<HTMLElement>(".quiz > div:not(.category-cut) > h2")
    .forEach((n) => fit(n, 154));
  document
    .querySelectorAll<HTMLElement>(".quiz .choice .choice-label")
    .forEach((n) => fit(n, (n.parentElement?.clientHeight || 0) - 34));
  document
    .querySelectorAll<HTMLElement>(
      ".answer-cut > div:first-child > div:nth-child(2)",
    )
    .forEach((n) => fit(n, 210));
  document
    .querySelectorAll<HTMLElement>(".broadcast h1")
    .forEach((n) => fit(n, 215));
}
