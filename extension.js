import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const COLOR_WARNING_YELLOW = '#FACC15';
const COLOR_ELAPSED_RED = '#EF4444';
const DEFAULT_BASE_COLOR = '#38BDF8';
const UPDATE_INTERVAL_SECONDS = 30;
const DAYS_PER_MONTH = 30.4375; // Average Gregorian month length (365.25 / 12)

/**
 * Parse a "YYYY-MM-DD HH:MM" (or ISO-like) date string into a local epoch timestamp (ms).
 *
 * @param {string} dateStr
 * @returns {number|null}
 */
function parseTargetDateMs(dateStr) {
    if (!dateStr || typeof dateStr !== 'string')
        return null;

    const trimmed = dateStr.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed);
    if (match) {
        const year = Number.parseInt(match[1], 10);
        const month = Number.parseInt(match[2], 10) - 1;
        const day = Number.parseInt(match[3], 10);
        const hour = match[4] !== undefined ? Number.parseInt(match[4], 10) : 0;
        const minute = match[5] !== undefined ? Number.parseInt(match[5], 10) : 0;
        const second = match[6] !== undefined ? Number.parseInt(match[6], 10) : 0;

        const dt = new Date(year, month, day, hour, minute, second, 0);
        if (!Number.isNaN(dt.getTime()))
            return dt.getTime();
    }

    const fallback = Date.parse(trimmed);
    return Number.isNaN(fallback) ? null : fallback;
}

/**
 * Compute accurate calendar + fractional month difference between two timestamps.
 *
 * @param {number} nowMs
 * @param {number} targetMs
 * @returns {number}
 */
function computeRemainingMonths(nowMs, targetMs) {
    const remainingMs = targetMs - nowMs;
    if (remainingMs <= 0)
        return 0;

    const nowDate = new Date(nowMs);
    const targetDate = new Date(targetMs);

    let wholeMonths =
        (targetDate.getFullYear() - nowDate.getFullYear()) * 12 +
        (targetDate.getMonth() - nowDate.getMonth());

    const anchor = new Date(nowMs);
    anchor.setMonth(anchor.getMonth() + wholeMonths);

    if (anchor.getTime() > targetMs) {
        wholeMonths -= 1;
        anchor.setTime(nowMs);
        anchor.setMonth(anchor.getMonth() + wholeMonths);
    }

    const remainderMs = Math.max(0, targetMs - anchor.getTime());
    const remainderDays = remainderMs / (1000 * 60 * 60 * 24);
    const fractionalMonths = remainderDays / DAYS_PER_MONTH;

    return wholeMonths + fractionalMonths;
}

/**
 * Format the value and unit for the top bar indicator.
 *
 * @param {number} remainingMs
 * @param {number} nowMs
 * @param {number} targetMs
 * @param {string} unit - 'h' | 'd' | 'm'
 * @returns {string}
 */
function formatUnitReadout(remainingMs, nowMs, targetMs, unit) {
    const normalizedUnit = ['h', 'd', 'm'].includes(unit) ? unit : 'd';

    if (remainingMs <= 0)
        return `0${normalizedUnit}`;

    if (normalizedUnit === 'h') {
        const hours = Math.max(1, Math.ceil(remainingMs / (1000 * 60 * 60)));
        return `${hours}h`;
    }

    if (normalizedUnit === 'm') {
        const months = computeRemainingMonths(nowMs, targetMs);
        if (months < 0.1)
            return '0.1m';
        const roundedTenth = Math.round(months * 10) / 10;
        if (Math.abs(roundedTenth - Math.round(roundedTenth)) < 0.05)
            return `${Math.max(1, Math.round(roundedTenth))}m`;
        return `${roundedTenth.toFixed(1)}m`;
    }

    // Default: 'd' (days)
    const days = Math.max(1, Math.ceil(remainingMs / (1000 * 60 * 60 * 24)));
    return `${days}d`;
}

/**
 * Format a rich human-readable breakdown for the popup menu.
 *
 * @param {number} remainingMs
 * @returns {string}
 */
function formatDetailedBreakdown(remainingMs) {
    if (remainingMs <= 0) {
        const overdueMs = Math.abs(remainingMs);
        const overdueDays = Math.floor(overdueMs / (1000 * 60 * 60 * 24));
        const overdueHours = Math.floor((overdueMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const overdueMins = Math.floor((overdueMs % (1000 * 60 * 60)) / (1000 * 60));
        return `Elapsed (${overdueDays}d ${overdueHours}h ${overdueMins}m ago)`;
    }

    const totalMinutes = Math.floor(remainingMs / (1000 * 60));
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;

    return `${days}d ${hours}h ${minutes}m remaining`;
}

/**
 * Determine warning threshold in milliseconds for a timer configuration.
 * Supports either explicit warningHours (default 24h) or 10% of total duration.
 *
 * @param {object} timerConfig
 * @param {number} targetMs
 * @returns {number}
 */
function computeWarningThresholdMs(timerConfig, targetMs) {
    const warningHours = Number.isFinite(Number(timerConfig.warningHours)) && Number(timerConfig.warningHours) >= 0
        ? Number(timerConfig.warningHours)
        : 24;

    if (timerConfig.usePercentWarning) {
        const createdMs = parseTargetDateMs(timerConfig.createdAt);
        if (createdMs !== null && targetMs > createdMs) {
            const totalDurationMs = targetMs - createdMs;
            return Math.max(1, Math.round(totalDurationMs * 0.10));
        }
    }

    return warningHours * 60 * 60 * 1000;
}

/**
 * Independent top-bar PanelMenu.Button for a single Deadline Countdown timer.
 */
const DeadlineTimerIndicator = GObject.registerClass(
class DeadlineTimerIndicator extends PanelMenu.Button {
    _init(timerConfig, extension) {
        super._init(0.0, `Deadline Countdown (${timerConfig.id})`, false);

        this._timerConfig = timerConfig;
        this._extension = extension;

        this._box = new St.BoxLayout({
            style_class: 'panel-status-menu-box',
        });

        this._label = new St.Label({
            text: '😎 ...',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'deadline-countdown-label',
        });

        this._box.add_child(this._label);
        this.add_child(this._box);

        this._buildPopupMenu();
        this.updateFromConfig(timerConfig);
    }

    _buildPopupMenu() {
        this.menu.removeAll();

        // 1. Title & Status header
        this._titleMenuItem = new PopupMenu.PopupMenuItem('', {
            reactive: false,
            can_focus: false,
        });
        this._titleMenuItem.label.add_style_class_name('deadline-countdown-menu-header');
        this.menu.addMenuItem(this._titleMenuItem);

        // 2. Full Breakdown section
        this._targetDateItem = new PopupMenu.PopupMenuItem('', {
            reactive: false,
            can_focus: false,
        });
        this._targetDateItem.label.add_style_class_name('deadline-countdown-menu-subtitle');
        this.menu.addMenuItem(this._targetDateItem);

        this._breakdownItem = new PopupMenu.PopupMenuItem('', {
            reactive: false,
            can_focus: false,
        });
        this._breakdownItem.label.add_style_class_name('deadline-countdown-menu-subtitle');
        this.menu.addMenuItem(this._breakdownItem);

        this._allUnitsSummaryItem = new PopupMenu.PopupMenuItem('', {
            reactive: false,
            can_focus: false,
        });
        this._allUnitsSummaryItem.label.add_style_class_name('deadline-countdown-menu-subtitle');
        this.menu.addMenuItem(this._allUnitsSummaryItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 3. Toggle Title in Top Bar
        this._showTitleSwitchItem = new PopupMenu.PopupSwitchMenuItem(
            'Show Title in Top Bar',
            Boolean(this._timerConfig.showTitle)
        );
        this._showTitleSwitchItem.connect('toggled', (_item, state) => {
            this._extension.updateTimerField(this._timerConfig.id, {showTitle: state});
        });
        this.menu.addMenuItem(this._showTitleSwitchItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 4. Quick-switch readout unit items
        const unitHeader = new PopupMenu.PopupMenuItem('Readout Unit', {
            reactive: false,
            can_focus: false,
        });
        unitHeader.label.add_style_class_name('deadline-countdown-menu-subtitle');
        this.menu.addMenuItem(unitHeader);

        this._unitItems = {};
        const unitOptions = [
            {unit: 'h', label: 'Hours (h)'},
            {unit: 'd', label: 'Days (d)'},
            {unit: 'm', label: 'Months (m)'},
        ];

        for (const opt of unitOptions) {
            const item = new PopupMenu.PopupMenuItem(opt.label);
            item.connect('activate', () => {
                this._extension.updateTimerField(this._timerConfig.id, {unit: opt.unit});
            });
            this._unitItems[opt.unit] = item;
            this.menu.addMenuItem(item);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 5. Quick-move panel box placement items
        const boxHeader = new PopupMenu.PopupMenuItem('Top Bar Position', {
            reactive: false,
            can_focus: false,
        });
        boxHeader.label.add_style_class_name('deadline-countdown-menu-subtitle');
        this.menu.addMenuItem(boxHeader);

        this._positionItems = {};
        const positionOptions = [
            {pos: 'left', label: 'Move Left'},
            {pos: 'center', label: 'Move Center'},
            {pos: 'right', label: 'Move Right'},
        ];

        for (const opt of positionOptions) {
            const item = new PopupMenu.PopupMenuItem(opt.label);
            item.connect('activate', () => {
                this._extension.updateTimerField(this._timerConfig.id, {position: opt.pos});
            });
            this._positionItems[opt.pos] = item;
            this.menu.addMenuItem(item);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 6. Open Preferences
        const prefsItem = new PopupMenu.PopupMenuItem('Open All Timer Settings');
        prefsItem.connect('activate', () => {
            this._extension.openPreferences();
        });
        this.menu.addMenuItem(prefsItem);
    }

    updateFromConfig(timerConfig) {
        this._timerConfig = timerConfig;
        this.refreshDisplay();
    }

    refreshDisplay() {
        const cfg = this._timerConfig;
        const nowMs = Date.now();
        const targetMs = parseTargetDateMs(cfg.targetDate);

        if (targetMs === null) {
            this._label.set_text(`😱 ${cfg.showTitle && cfg.title ? `${cfg.title} ` : ''}Invalid Date`);
            this._label.set_style(`color: ${COLOR_ELAPSED_RED};`);
            this._titleMenuItem.label.set_text(`${cfg.title || 'Unnamed Timer'} (Invalid Date)`);
            this._targetDateItem.label.set_text(`Target: ${cfg.targetDate || 'Not set'}`);
            this._breakdownItem.label.set_text('Please enter YYYY-MM-DD HH:MM in Preferences');
            this._allUnitsSummaryItem.label.set_text('');
            return;
        }

        const remainingMs = targetMs - nowMs;
        const warningThresholdMs = computeWarningThresholdMs(cfg, targetMs);
        const unit = ['h', 'd', 'm'].includes(cfg.unit) ? cfg.unit : 'd';
        const readout = formatUnitReadout(remainingMs, nowMs, targetMs, unit);

        let emoji = '😎';
        let textColor = cfg.color && /^#[0-9A-Fa-f]{6}$/.test(cfg.color.trim())
            ? cfg.color.trim()
            : DEFAULT_BASE_COLOR;
        let stateName = 'Normal';

        if (remainingMs <= 0) {
            emoji = '😱';
            textColor = COLOR_ELAPSED_RED;
            stateName = 'Elapsed / Overdue';
        } else if (remainingMs <= warningThresholdMs) {
            emoji = '😱';
            textColor = COLOR_WARNING_YELLOW;
            stateName = 'Close to Elapsing';
        }

        const optionalLabel = cfg.showTitle && cfg.title && cfg.title.trim().length > 0
            ? `${cfg.title.trim()} `
            : '';

        this._label.set_text(`${emoji} ${optionalLabel}${readout}`);
        this._label.set_style(`color: ${textColor};`);

        // Update PopupMenu details
        const titleText = cfg.title && cfg.title.trim().length > 0 ? cfg.title.trim() : 'Deadline';
        this._titleMenuItem.label.set_text(`${emoji}  ${titleText} — ${stateName}`);
        this._targetDateItem.label.set_text(`Target Date: ${cfg.targetDate}`);
        this._breakdownItem.label.set_text(formatDetailedBreakdown(remainingMs));

        const hoursReadout = formatUnitReadout(remainingMs, nowMs, targetMs, 'h');
        const daysReadout = formatUnitReadout(remainingMs, nowMs, targetMs, 'd');
        const monthsReadout = formatUnitReadout(remainingMs, nowMs, targetMs, 'm');
        this._allUnitsSummaryItem.label.set_text(
            `Equivalents: ${hoursReadout}  •  ${daysReadout}  •  ${monthsReadout}`
        );

        if (this._showTitleSwitchItem) {
            this._showTitleSwitchItem.setToggleState(Boolean(cfg.showTitle));
        }

        // Update active ornament on unit & position items
        for (const [u, item] of Object.entries(this._unitItems)) {
            item.setOrnament(
                u === unit ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE
            );
        }

        const pos = ['left', 'center', 'right'].includes(cfg.position) ? cfg.position : 'right';
        for (const [p, item] of Object.entries(this._positionItems)) {
            item.setOrnament(
                p === pos ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE
            );
        }
    }
});

const EmptyCountdownIndicator = GObject.registerClass(
class EmptyCountdownIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, 'Deadline Countdown (No Active Timers)', false);

        this._extension = extension;

        const box = new St.BoxLayout({
            style_class: 'panel-status-menu-box',
        });

        const label = new St.Label({
            text: '⏱ +',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'deadline-countdown-label',
        });

        box.add_child(label);
        this.add_child(box);

        const headerItem = new PopupMenu.PopupMenuItem('No Active Timers', {
            reactive: false,
            can_focus: false,
        });
        headerItem.label.add_style_class_name('deadline-countdown-menu-header');
        this.menu.addMenuItem(headerItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const addTimerItem = new PopupMenu.PopupMenuItem('Add New Timer (Open Settings)');
        addTimerItem.connect('activate', () => {
            this._extension.openPreferences();
        });
        this.menu.addMenuItem(addTimerItem);
    }
});

export default class DeadlineCountdownExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._indicators = new Map(); // timerId -> { indicator, position }
        this._emptyIndicator = null;
        this._isUpdatingSettings = false;

        this._ensureValidInitialTimers();
        this._syncIndicators();

        this._settingsChangedId = this._settings.connect('changed::timers-json', () => {
            if (!this._isUpdatingSettings)
                this._syncIndicators();
        });

        this._timeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            UPDATE_INTERVAL_SECONDS,
            () => {
                this._refreshAllIndicators();
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    disable() {
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = null;
        }

        if (this._settings && this._settingsChangedId) {
            this._settings.disconnect(this._settingsChangedId);
            this._settingsChangedId = null;
        }

        this._destroyAllIndicators();
        this._settings = null;
    }

    /**
     * Ensure that if GSettings has no valid JSON array (e.g. corrupted), a default timer 30 days
     * in the future is initialized cleanly.
     */
    _ensureValidInitialTimers() {
        const raw = this._settings.get_string('timers-json');
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed))
                return;
        } catch (_err) {
            // Fall through and reset to default
        }

        const now = new Date();
        const future = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        const pad = n => String(n).padStart(2, '0');
        const targetDate = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())} 09:00`;
        const createdAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

        const defaultTimers = [
            {
                id: 'default-1',
                title: 'Project Deadline',
                showTitle: false,
                enabled: true,
                targetDate,
                unit: 'd',
                color: DEFAULT_BASE_COLOR,
                position: 'right',
                warningHours: 24,
                usePercentWarning: false,
                createdAt,
            },
        ];

        this._isUpdatingSettings = true;
        this._settings.set_string('timers-json', JSON.stringify(defaultTimers));
        this._isUpdatingSettings = false;
    }

    _getTimersArray() {
        const raw = this._settings.get_string('timers-json');
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (err) {
            console.error(`[Deadline Countdown] Failed to parse timers-json: ${err}`);
            return [];
        }
    }

    /**
     * Update specific fields on a single timer by id and persist to GSettings.
     *
     * @param {string} timerId
     * @param {object} patch
     */
    updateTimerField(timerId, patch) {
        if (!this._settings)
            return;

        const timers = this._getTimersArray();
        let changed = false;

        for (let i = 0; i < timers.length; i++) {
            if (timers[i] && timers[i].id === timerId) {
                timers[i] = {...timers[i], ...patch};
                changed = true;
                break;
            }
        }

        if (changed) {
            this._settings.set_string('timers-json', JSON.stringify(timers));
        }
    }

    /**
     * Synchronize top bar PanelMenu.Button indicators with the current GSettings timers-json array.
     * Handles adding new timers, deleting removed/disabled timers, moving timers across boxes
     * (left, center, right) by destroying & re-registering them, and updating existing ones in-place.
     */
    _syncIndicators() {
        const timers = this._getTimersArray();
        const activeIds = new Set();

        for (const timer of timers) {
            if (!timer || !timer.id)
                continue;

            const isEnabled = timer.enabled !== false;
            if (!isEnabled)
                continue;

            activeIds.add(timer.id);
            const desiredBox = ['left', 'center', 'right'].includes(timer.position)
                ? timer.position
                : 'right';

            const existing = this._indicators.get(timer.id);
            if (existing) {
                if (existing.position !== desiredBox) {
                    // Box placement changed: destroy and re-register in the new top panel box
                    existing.indicator.destroy();
                    this._indicators.delete(timer.id);
                    this._createAndRegisterIndicator(timer, desiredBox);
                } else {
                    existing.indicator.updateFromConfig(timer);
                }
            } else {
                this._createAndRegisterIndicator(timer, desiredBox);
            }
        }

        // Remove indicators for deleted or hidden timers
        for (const [timerId, entry] of this._indicators.entries()) {
            if (!activeIds.has(timerId)) {
                entry.indicator.destroy();
                this._indicators.delete(timerId);
            }
        }

        // Show placeholder indicator when no active timers exist so Settings stay accessible
        if (this._indicators.size === 0) {
            this._ensureEmptyIndicator();
        } else {
            this._destroyEmptyIndicator();
        }
    }

    _ensureEmptyIndicator() {
        if (this._emptyIndicator)
            return;

        const indicatorId = 'deadline-countdown-empty';
        if (Main.panel.statusArea[indicatorId]) {
            Main.panel.statusArea[indicatorId].destroy();
        }

        this._emptyIndicator = new EmptyCountdownIndicator(this);
        Main.panel.addToStatusArea(indicatorId, this._emptyIndicator, 0, 'right');
    }

    _destroyEmptyIndicator() {
        if (this._emptyIndicator) {
            this._emptyIndicator.destroy();
            this._emptyIndicator = null;
        }
    }

    _createAndRegisterIndicator(timerConfig, boxName) {
        const indicatorId = `deadline-countdown-${timerConfig.id}`;
        if (Main.panel.statusArea[indicatorId]) {
            Main.panel.statusArea[indicatorId].destroy();
        }

        const indicator = new DeadlineTimerIndicator(timerConfig, this);
        const positionIndex = boxName === 'right' ? 0 : -1;
        Main.panel.addToStatusArea(indicatorId, indicator, positionIndex, boxName);
        this._indicators.set(timerConfig.id, {
            indicator,
            position: boxName,
        });
    }

    _refreshAllIndicators() {
        for (const entry of this._indicators.values()) {
            entry.indicator.refreshDisplay();
        }
    }

    _destroyAllIndicators() {
        this._destroyEmptyIndicator();

        if (!this._indicators)
            return;

        for (const entry of this._indicators.values()) {
            entry.indicator.destroy();
        }
        this._indicators.clear();
    }
}
