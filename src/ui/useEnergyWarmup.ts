import { useEffect } from "react";
import type { EnergyTabInput } from "../core/energyTab";
import { cachedEnergy, requestEnergy } from "./energyCache";

/** Waits this long after the inputs last changed, so quick successive changes start only one. */
const delayMs = 400;

/**
 * Works out the energy solver's results ahead (from what's saved in the browser, or in a web worker) while
 * another tab is shown: whenever the box, settings, dish, pins or exclusions change, so opening the energy
 * solver shows them at once. Does nothing when they're in memory already, or where there are no web workers
 * (the page then works them out when it's opened). Opening the tab takes over the work in progress.
 */
export function useEnergyWarmup(input: EnergyTabInput, key: string, active: boolean) {
	useEffect(() => {
		if (!active || input.box.length === 0 || cachedEnergy(key)) return;
		let release: (() => void) | undefined;
		const timer = setTimeout(() => {
			const req = requestEnergy(key, input);
			req?.promise.catch(() => {});
			release = req?.release;
		}, delayMs);
		return () => {
			clearTimeout(timer);
			release?.();
		};
	}, [key, active]);
}
