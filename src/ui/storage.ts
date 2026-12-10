import { useEffect, useRef, useState } from "react";

/** Prefix of every localStorage key the app saves (and Google sync copies). */
export const storagePrefix = "pscalc.";
/** Fired on window after saved values were replaced from outside (e.g. by Google sync): hooks re-read them. */
export const storageReplacedEvent = "pscalc:storage-replaced";
/** Fired on window when a hook saved a changed value. */
export const storageChangedEvent = "pscalc:storage-changed";

function read<T>(key: string, initial: T): T {
	try {
		const raw = localStorage.getItem(key);
		return raw === null ? initial : (JSON.parse(raw) as T);
	} catch {
		return initial;
	}
}

/** useState that persists JSON to localStorage. */
export function useStoredState<T>(key: string, initial: T): [T, (v: T) => void] {
	// The first render's default: a literal like [] is a new object every render, and read() hands this one back.
	const fallback = useRef(initial).current;
	const [value, setValue] = useState<T>(() => read(key, fallback));
	useEffect(() => {
		const reload = () => setValue(read(key, fallback));
		window.addEventListener(storageReplacedEvent, reload);
		return () => window.removeEventListener(storageReplacedEvent, reload);
	}, [key, fallback]);
	useEffect(() => {
		const raw = JSON.stringify(value);
		const stored = localStorage.getItem(key);
		if (stored === raw) return;
		// A default nobody chose isn't saved: saving it would count as a change on this device, and every
		// device adding a new setting's default would then clash in Google sync.
		if (stored === null && value === fallback) return;
		localStorage.setItem(key, raw);
		window.dispatchEvent(new Event(storageChangedEvent));
	}, [key, value, fallback]);
	return [value, setValue];
}
