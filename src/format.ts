import { t, activeMonthNames } from "./locales";
export interface TraceTimeSettings {
	/** 档位 1：多少分钟内显示“刚刚”，0 = 关闭 */
	justNowMinutes: number;
	/** 档位 2：多少分钟内显示“N 分钟前”，0 = 关闭 */
	minutesAgoLimit: number;
	/** 档位 3：多少小时内显示“N 小时前”，0 = 关闭 */
	hoursAgoLimit: number;
	/** 档位 4：今天的块显示 HH:mm */
	todayTimeOnly: boolean;
	/** 档位 5：昨天的块显示“昨天 HH:mm” */
	yesterdayWithTime: boolean;
	/** 档位 6：多少天内显示“N 天前”，0 = 关闭 */
	daysAgoLimit: number;
	weeksAgoLimit: number;
	monthsAgoLimit: number;
	mobileSwipe: boolean;
	/** 档位 9：今年的块显示 MM-DD */
	thisYearShort: boolean;
	/** 回退格式：更早的块按此显示，占位符见 renderDateFormat */
	dateFormat: string;
	/** 标签字号（px） */
	labelFontSize: number;
	/** 紧凑模式：关闭限制行宽或页边距不足时收起为圆点，悬停展开 */
	compactLabels: boolean;
	/** 标签垂直位置：块首行 / 块中间 / 块末行（首末行指该行的行内居中） */
	labelVertical: "start" | "middle" | "end";
}

export const DEFAULT_SETTINGS: TraceTimeSettings = {
	justNowMinutes: 3,
	minutesAgoLimit: 60,
	hoursAgoLimit: 24,
	todayTimeOnly: false,
	yesterdayWithTime: true,
	daysAgoLimit: 0,
	weeksAgoLimit: 0,
	monthsAgoLimit: 0,
	mobileSwipe: false,
	thisYearShort: false,
	dateFormat: "YYYY-MM-DD HH:mm",
	labelFontSize: 12,
	compactLabels: true,
	labelVertical: "middle",
};

export function nowMinutes(): number {
	return Math.floor(Date.now() / 60000);
}

function pad2(n: number): string {
	return String(n).padStart(2, "0");
}

/**
 * Renders a date using a format string. Placeholders:
 * YYYY=4-digit year  YY=2-digit year  MM=month  M=month (no leading zero)
 * DD=day  D=day (no leading zero)  HH=hour  mm=minute  MMM=short month name
 * W=week of the month (days 1-7 = week 1, and so on)
 * Text wrapped in single quotes ('like this') is inserted literally.
 */
export function renderDateFormat(format: string, d: Date): string {
	const tokens: Record<string, string> = {
		YYYY: String(d.getFullYear()),
		YY: pad2(d.getFullYear() % 100),
		MMM: activeMonthNames[d.getMonth()],
		MM: pad2(d.getMonth() + 1),
		M: String(d.getMonth() + 1),
		DD: pad2(d.getDate()),
		D: String(d.getDate()),
		HH: pad2(d.getHours()),
		mm: pad2(d.getMinutes()),
		W: String(Math.ceil(d.getDate() / 7)),
	};
	return format.replace(/'([^']*)'|MMM|YYYY|YY|MM|M|DD|D|HH|mm|W/g, (match, literal: string | undefined) => {
		if (literal !== undefined) return literal;
		return tokens[match];
	});
}

/** 本地日历日序号，用于计算“差几天”（按自然日而不是 24 小时）。 */
function daySerial(d: Date): number {
	return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

/**
 * 阶梯式显示规则：从上往下匹配，命中即停；某档关闭（阈值 0 / 开关关）
 * 则落到下一档，最后由完整日期格式兜底。
 * 纯显示层逻辑：存储的永远是分钟时间戳。
 */
export function formatTimestamp(
	minutes: number,
	settings: TraceTimeSettings,
	now: Date = new Date()
): string {
	const d = new Date(minutes * 60000);
	const diffMin = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60000));

	// 1. 刚刚
	if (settings.justNowMinutes > 0 && diffMin < settings.justNowMinutes) return t.justNow;

	// 2. N 分钟前
	if (settings.minutesAgoLimit > 0 && diffMin < settings.minutesAgoLimit) {
		return t.minutesAgo(diffMin);
	}

	// 3. N 小时前
	const diffHours = Math.floor(diffMin / 60);
	if (settings.hoursAgoLimit > 0 && diffHours >= 1 && diffHours < settings.hoursAgoLimit) {
		return t.hoursAgo(diffHours);
	}

	const dayDiff = daySerial(now) - daySerial(d);

	// 4. 今天 HH:mm
	if (settings.todayTimeOnly && dayDiff === 0) {
		return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
	}

	// 5. 昨天 HH:mm
	if (settings.yesterdayWithTime && dayDiff === 1) {
		return t.yesterdayAt(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
	}

	// 6. N 天前
	if (settings.daysAgoLimit > 0 && dayDiff >= 1 && dayDiff <= settings.daysAgoLimit) {
		return t.daysAgo(dayDiff);
	}

	const weeks = Math.floor(dayDiff / 7);
	if (weeks >= 1 && weeks <= settings.weeksAgoLimit) return t.weeksAgo(weeks);

	if (settings.monthsAgoLimit > 0 && dayDiff >= 28) {
		// 按周年日计算整月，短月以月末为准（1 月 31 日 → 2 月 28/29 日）。
		let months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
		const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
		if (now.getDate() < Math.min(d.getDate(), lastDay)) months--;
		if (months >= 1 && months <= settings.monthsAgoLimit) return t.monthsAgo(months);
	}

	// 9. 今年 MM-DD
	if (settings.thisYearShort && d.getFullYear() === now.getFullYear()) {
		return renderDateFormat("MM-DD", d);
	}

	// 回退：完整日期格式
	return renderDateFormat(settings.dateFormat || "YYYY-MM-DD HH:mm", d);
}
