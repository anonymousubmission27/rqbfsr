import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

const PREFIX = "rv2-";
const SYNC = "rv-pref";

export function readPref<T>(key: string, fallback: T, valid?: (v: unknown) => boolean): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    const v: unknown = JSON.parse(raw);
    if (valid ? !valid(v) : typeof v !== typeof fallback) return fallback;
    return v as T;
  } catch {
    return fallback;
  }
}

export function usePref<T>(key: string, fallback: T, valid?: (v: unknown) => boolean): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => readPref(key, fallback, valid));
  const last = useRef(value);
  last.current = value;
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; value: T; from: unknown }>).detail;
      if (d.key !== key || d.from === last || Object.is(d.value, last.current)) return;
      last.current = d.value;
      setValue(d.value);
    };
    addEventListener(SYNC, on);
    return () => removeEventListener(SYNC, on);
  }, [key]);
  const set = useCallback<Dispatch<SetStateAction<T>>>(action => {
    const next = typeof action === "function" ? (action as (prev: T) => T)(last.current) : action;
    if (Object.is(next, last.current)) return;
    last.current = next;
    setValue(next);
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(next));
    } catch {
    }
    dispatchEvent(new CustomEvent(SYNC, { detail: { key, value: next, from: last } }));
  }, [key]);
  return [value, set];
}

export const oneOf = <T extends string>(...values: T[]) => (v: unknown): boolean => values.includes(v as T);
