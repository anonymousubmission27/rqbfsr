import { useLayoutEffect, useRef } from "react";
import type { Year } from "../lib/route";
import { CITY, drawSkyline } from "../lib/skyline";

export default function Skyline({ year, on }: { year: Year; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), name = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!on) return;
    const cv = ref.current!, page = cv.closest("main")!, box = page.getBoundingClientRect();
    const pair = page.querySelector(".home-pair")!.getBoundingClientRect();
    const horizon = Math.round(page.querySelector(".home-debate ol")!.getBoundingClientRect().top - box.top + page.scrollTop - 10);
    const W = page.clientWidth, below = Math.max(60, Math.min(170, page.scrollHeight - horizon));
    cv.style.width = `${W}px`; cv.style.height = `${horizon + below}px`;
    name.current!.style.top = `${pair.bottom - box.top + page.scrollTop + 9}px`; name.current!.style.left = `${pair.left - box.left}px`; name.current!.style.width = `${pair.width}px`;
    drawSkyline(cv, year, W, horizon, below, getComputedStyle(cv).color);
  }, [year, on]);
  return <div className={"skyline" + (on ? " on" : "")} aria-hidden="true"><canvas ref={ref} /><span ref={name}>{CITY[year]}</span></div>;
}
