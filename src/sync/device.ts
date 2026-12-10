/**
 * Which device saved the sync file, so a sync question can name the other copy ("Safari on iPhone"). Read
 * from the browser's user agent: its operating system and browser, both product names.
 */
export interface DeviceInfo {
	os?: string;
	browser?: string;
}

/** The device a user agent string describes; `maxTouchPoints` tells an iPad (which says "Macintosh") from a Mac. */
export function detectDevice(userAgent: string, maxTouchPoints = 0): DeviceInfo {
	const ua = userAgent;
	const os = /iPhone|iPod/.test(ua)
		? "iPhone"
		: /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
			? "iPad"
			: /Android/.test(ua)
				? "Android"
				: /Windows/.test(ua)
					? "Windows"
					: /Macintosh|Mac OS X/.test(ua)
						? "Mac"
						: /CrOS/.test(ua)
							? "ChromeOS"
							: /Linux/.test(ua)
								? "Linux"
								: undefined;
	// Order matters: Edge and Samsung Internet also say "Chrome", Chrome also says "Safari".
	const browser = /Edg(e|A|iOS)?\//.test(ua)
		? "Edge"
		: /SamsungBrowser\//.test(ua)
			? "Samsung Internet"
			: /OPR\/|Opera/.test(ua)
				? "Opera"
				: /Firefox\/|FxiOS\//.test(ua)
					? "Firefox"
					: /Chrome\/|CriOS\//.test(ua)
						? "Chrome"
						: /Safari\//.test(ua)
							? "Safari"
							: undefined;
	return { ...(os && { os }), ...(browser && { browser }) };
}

/** This browser's device. */
export function thisDevice(): DeviceInfo {
	if (typeof navigator === "undefined") return {};
	return detectDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}
