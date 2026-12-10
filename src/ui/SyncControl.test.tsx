// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { storageChangedEvent, useStoredState } from "./storage";
import { BoxConflictPanel, deviceLabel } from "./SyncControl";

afterEach(() => {
	cleanup();
	localStorage.clear();
});

test("a default nobody chose isn't saved (so it isn't a change for Google sync), a chosen value is", () => {
	const changed = vi.fn();
	window.addEventListener(storageChangedEvent, changed);
	const { result } = renderHook(() => useStoredState<string[]>("pscalc.test", []));
	expect(localStorage.getItem("pscalc.test")).toBeNull();
	expect(changed).not.toHaveBeenCalled();
	act(() => result.current[1](["a"]));
	expect(localStorage.getItem("pscalc.test")).toBe('["a"]');
	expect(changed).toHaveBeenCalledTimes(1);
	window.removeEventListener(storageChangedEvent, changed);
});

test("the sync's question lists each Pokémon changed on both sides with what differs, this device's copy picked", () => {
	const onApply = vi.fn();
	render(
		<BoxConflictPanel
			conflicts={[
				{
					id: "p",
					local: { id: "p", pokemonName: "Pikachu", nickname: "Sparky", level: 30, skillLevel: 3 },
					remote: { id: "p", pokemonName: "Pikachu", nickname: "Sparky", level: 32, skillLevel: 3 },
				},
				{ id: "e", local: { id: "e", pokemonName: "Eevee", level: 20 }, remote: undefined },
			]}
			onApply={onApply}
		/>,
	);
	expect(screen.getByText(/Pikachu "Sparky"/)).toBeTruthy();
	expect(screen.getByLabelText("This device: Lv 30", { exact: false })).toBeTruthy();
	expect(screen.getByLabelText("Google Drive: Lv 32", { exact: false })).toBeTruthy();
	expect(screen.getByLabelText("Google Drive: deleted", { exact: false })).toBeTruthy();
	fireEvent.click(screen.getByLabelText("Google Drive: deleted", { exact: false }));
	fireEvent.click(screen.getByText("Apply"));
	expect(onApply).toHaveBeenCalledWith({ e: "remote" });
});

test("the sync's question names the device that saved the other copy, when it's known", () => {
	render(
		<BoxConflictPanel
			conflicts={[
				{ id: "p", local: { id: "p", pokemonName: "Pikachu", level: 30 }, remote: { id: "p", pokemonName: "Pikachu", level: 32 } },
			]}
			remoteDevice={{ os: "iPhone", browser: "Safari" }}
			onApply={() => {}}
		/>,
	);
	expect(screen.getByLabelText("Safari on iPhone: Lv 32", { exact: false })).toBeTruthy();
	expect(deviceLabel({ os: "Windows" })).toBe("Windows");
	expect(deviceLabel({})).toBeUndefined();
});
