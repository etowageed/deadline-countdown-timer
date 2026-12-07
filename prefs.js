import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const DEFAULT_BASE_COLOR = '#38BDF8';
const UNIT_CODES = ['h', 'd', 'm'];
const UNIT_LABELS = ['Hours (h)', 'Days (d)', 'Months (m)'];
const POSITION_CODES = ['left', 'center', 'right'];
const POSITION_LABELS = ['Left Box', 'Center Box', 'Right Box'];

/**
 * Convert a Gdk.RGBA instance to an uppercase #RRGGBB hex string.
 *
 * @param {Gdk.RGBA} rgba
 * @returns {string}
 */
function rgbaToHex(rgba) {
    const toByteHex = val =>
        Math.max(0, Math.min(255, Math.round(val * 255)))
            .toString(16)
            .padStart(2, '0')
            .toUpperCase();
    return `#${toByteHex(rgba.red)}${toByteHex(rgba.green)}${toByteHex(rgba.blue)}`;
}

/**
 * Generate a formatted "YYYY-MM-DD HH:MM" timestamp string for N days in the future.
 *
 * @param {number} daysFromNow
 * @returns {string}
 */
function formatFutureDate(daysFromNow = 30) {
    const dt = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
    const pad = n => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} 09:00`;
}

/**
 * Format current timestamp as "YYYY-MM-DD HH:MM".
 *
 * @returns {string}
 */
function formatNowDate() {
    const dt = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export default class DeadlineCountdownPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(700, 680);

        const page = new Adw.PreferencesPage({
            title: 'Deadline Timers',
            icon_name: 'alarm-symbolic',
        });
        window.add(page);

        // Top Overview & Add Timer Group
        const headerGroup = new Adw.PreferencesGroup({
            title: 'Deadline Countdown Indicators',
            description:
                'Manage persistent top bar countdown timers. Normal state shows 😎 in your custom color; ' +
                'close-to-elapsing shows 😱 in yellow (#FACC15); elapsed shows 😱 in red (#EF4444).',
        });
        page.add(headerGroup);

        const addTimerRow = new Adw.ActionRow({
            title: 'Add New Countdown Timer',
            subtitle: 'Create an independent top bar indicator with its own target date, unit, color, and panel box',
        });

        const addButton = new Gtk.Button({
            label: 'Add New Timer',
            valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action'],
        });
        addTimerRow.add_suffix(addButton);
        addTimerRow.set_activatable_widget(addButton);
        headerGroup.add(addTimerRow);

        // Group holding all timer ExpanderRows
        const timersGroup = new Adw.PreferencesGroup({
            title: 'Configured Timers',
        });
        page.add(timersGroup);

        let currentRows = [];
        let isInternalSave = false;

        const getTimers = () => {
            try {
                const parsed = JSON.parse(settings.get_string('timers-json'));
                return Array.isArray(parsed) ? parsed : [];
            } catch (_e) {
                return [];
            }
        };

        const saveTimers = (timersArray, rebuildUI = false) => {
            isInternalSave = true;
            settings.set_string('timers-json', JSON.stringify(timersArray));
            isInternalSave = false;
            if (rebuildUI)
                rebuildTimerRows();
        };

        const updateSingleTimer = (timerId, patch, expanderRowToUpdate = null) => {
            const timers = getTimers();
            for (let i = 0; i < timers.length; i++) {
                if (timers[i] && timers[i].id === timerId) {
                    timers[i] = {...timers[i], ...patch};
                    if (expanderRowToUpdate) {
                        const updated = timers[i];
                        const unitLabel = updated.unit || 'd';
                        const posLabel = updated.position || 'right';
                        const visLabel = updated.enabled === false ? ' [Hidden]' : '';
                        expanderRowToUpdate.set_title(
                            GLib.markup_escape_text(updated.title || 'Unnamed Timer', -1)
                        );
                        expanderRowToUpdate.set_subtitle(
                            GLib.markup_escape_text(
                                `Target: ${updated.targetDate || 'Not set'}  •  Unit: ${unitLabel}  •  Box: ${posLabel}${visLabel}`,
                                -1
                            )
                        );
                    }
                    break;
                }
            }
            saveTimers(timers, false);
        };

        const rebuildTimerRows = () => {
            for (const row of currentRows) {
                timersGroup.remove(row);
            }
            currentRows = [];

            const timers = getTimers();

            if (timers.length === 0) {
                const emptyRow = new Adw.ActionRow({
                    title: 'No timers configured',
                    subtitle: 'Click "Add New Timer" above to create your first top bar countdown.',
                });
                timersGroup.add(emptyRow);
                currentRows.push(emptyRow);
                return;
            }

            timers.forEach((timer, idx) => {
                const unitLabel = timer.unit || 'd';
                const posLabel = timer.position || 'right';
                const visLabel = timer.enabled === false ? ' [Hidden]' : '';

                const expander = new Adw.ExpanderRow({
                    title: GLib.markup_escape_text(timer.title || `Timer ${idx + 1}`, -1),
                    subtitle: GLib.markup_escape_text(
                        `Target: ${timer.targetDate || 'Not set'}  •  Unit: ${unitLabel}  •  Box: ${posLabel}${visLabel}`,
                        -1
                    ),
                    expanded: idx === 0 || timers.length === 1,
                });

                // 1. Enabled / Visibility Toggle
                const enabledRow = new Adw.SwitchRow({
                    title: 'Show Indicator in Top Bar',
                    subtitle: 'Toggle visibility of this countdown timer without deleting it',
                    active: timer.enabled !== false,
                });
                enabledRow.connect('notify::active', row => {
                    updateSingleTimer(timer.id, {enabled: row.get_active()}, expander);
                });
                expander.add_row(enabledRow);

                // 2. Title EntryRow
                const titleRow = new Adw.EntryRow({
                    title: 'Deadline Title',
                    text: timer.title || '',
                });
                titleRow.connect('changed', entry => {
                    updateSingleTimer(timer.id, {title: entry.get_text()}, expander);
                });
                expander.add_row(titleRow);

                // 3. Show Title in Top Bar SwitchRow
                const showTitleRow = new Adw.SwitchRow({
                    title: 'Display Title Next to Emoji in Top Bar',
                    subtitle: 'Renders "[EMOJI] [TITLE] [VALUE][UNIT]" instead of "[EMOJI] [VALUE][UNIT]"',
                    active: Boolean(timer.showTitle),
                });
                showTitleRow.connect('notify::active', row => {
                    updateSingleTimer(timer.id, {showTitle: row.get_active()}, expander);
                });
                expander.add_row(showTitleRow);

                // 4. Target Date/Time EntryRow (YYYY-MM-DD HH:MM)
                const dateRow = new Adw.EntryRow({
                    title: 'Target Date & Time (YYYY-MM-DD HH:MM)',
                    text: timer.targetDate || formatFutureDate(30),
                });
                dateRow.connect('changed', entry => {
                    updateSingleTimer(timer.id, {targetDate: entry.get_text().trim()}, expander);
                });
                expander.add_row(dateRow);

                // 5. Readout Unit ComboRow (h / d / m)
                const unitModel = Gtk.StringList.new(UNIT_LABELS);
                const currentUnitIdx = Math.max(0, UNIT_CODES.indexOf(timer.unit || 'd'));
                const unitComboRow = new Adw.ComboRow({
                    title: 'Time Unit Readout',
                    subtitle: 'Switch between total hours (h), days (d), or months (m)',
                    model: unitModel,
                    selected: currentUnitIdx,
                });
                unitComboRow.connect('notify::selected', row => {
                    const selectedCode = UNIT_CODES[row.get_selected()] || 'd';
                    updateSingleTimer(timer.id, {unit: selectedCode}, expander);
                });
                expander.add_row(unitComboRow);

                // 6. Panel Position ComboRow (left / center / right)
                const posModel = Gtk.StringList.new(POSITION_LABELS);
                const currentPosIdx = Math.max(0, POSITION_CODES.indexOf(timer.position || 'right'));
                const posComboRow = new Adw.ComboRow({
                    title: 'Top Bar Panel Box Position',
                    subtitle: 'Dynamically move this indicator between Left, Center, or Right panel boxes',
                    model: posModel,
                    selected: currentPosIdx,
                });
                posComboRow.connect('notify::selected', row => {
                    const selectedPos = POSITION_CODES[row.get_selected()] || 'right';
                    updateSingleTimer(timer.id, {position: selectedPos}, expander);
                });
                expander.add_row(posComboRow);

                // 7. Custom Base Color (Gtk.ColorDialogButton)
                const colorRow = new Adw.ActionRow({
                    title: 'Normal State Text Color',
                    subtitle: 'Custom hex color when remaining time is above warning threshold (😎)',
                });

                const colorDialog = new Gtk.ColorDialog({
                    with_alpha: false,
                    title: `Select Color for ${timer.title || 'Timer'}`,
                });
                const rgba = new Gdk.RGBA();
                if (!rgba.parse(timer.color || DEFAULT_BASE_COLOR)) {
                    rgba.parse(DEFAULT_BASE_COLOR);
                }

                const colorButton = new Gtk.ColorDialogButton({
                    dialog: colorDialog,
                    rgba,
                    valign: Gtk.Align.CENTER,
                });
                colorButton.connect('notify::rgba', btn => {
                    const hex = rgbaToHex(btn.get_rgba());
                    updateSingleTimer(timer.id, {color: hex}, expander);
                });

                colorRow.add_suffix(colorButton);
                colorRow.set_activatable_widget(colorButton);
                expander.add_row(colorRow);

                // 8. Warning Threshold Hours (Adw.SpinRow)
                const warningAdjustment = new Gtk.Adjustment({
                    lower: 1,
                    upper: 8760,
                    step_increment: 1,
                    page_increment: 24,
                    value: Number.isFinite(Number(timer.warningHours)) ? Number(timer.warningHours) : 24,
                });
                const warningSpinRow = new Adw.SpinRow({
                    title: 'Warning Threshold (Hours)',
                    subtitle: 'Switches to 😱 and yellow (#FACC15) when remaining hours ≤ this value',
                    adjustment: warningAdjustment,
                });
                warningSpinRow.connect('notify::value', row => {
                    updateSingleTimer(timer.id, {warningHours: Math.round(row.get_value())}, expander);
                });
                expander.add_row(warningSpinRow);

                // 9. Optional 10% Duration Warning Mode
                const percentWarningRow = new Adw.SwitchRow({
                    title: 'Use 10% of Total Duration as Warning Threshold',
                    subtitle: 'When enabled, enters warning state in the final 10% of the timer duration',
                    active: Boolean(timer.usePercentWarning),
                });
                percentWarningRow.connect('notify::active', row => {
                    updateSingleTimer(timer.id, {usePercentWarning: row.get_active()}, expander);
                });
                expander.add_row(percentWarningRow);

                // 10. Delete Timer Row
                const deleteRow = new Adw.ActionRow({
                    title: 'Remove Timer',
                    subtitle: 'Permanently delete this countdown timer from the top bar',
                });
                const deleteButton = new Gtk.Button({
                    label: 'Delete Timer',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['destructive-action'],
                });
                deleteButton.connect('clicked', () => {
                    const updated = getTimers().filter(t => t && t.id !== timer.id);
                    saveTimers(updated, true);
                });
                deleteRow.add_suffix(deleteButton);
                deleteRow.set_activatable_widget(deleteButton);
                expander.add_row(deleteRow);

                timersGroup.add(expander);
                currentRows.push(expander);
            });
        };

        addButton.connect('clicked', () => {
            const timers = getTimers();
            const newIndex = timers.length + 1;
            const uniqueId = `timer-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
            const newTimer = {
                id: uniqueId,
                title: `Deadline ${newIndex}`,
                showTitle: false,
                enabled: true,
                targetDate: formatFutureDate(30),
                unit: 'd',
                color: DEFAULT_BASE_COLOR,
                position: 'right',
                warningHours: 24,
                usePercentWarning: false,
                createdAt: formatNowDate(),
            };
            timers.push(newTimer);
            saveTimers(timers, true);
        });

        const settingsSignalId = settings.connect('changed::timers-json', () => {
            if (!isInternalSave)
                rebuildTimerRows();
        });

        window.connect('close-request', () => {
            if (settingsSignalId)
                settings.disconnect(settingsSignalId);
            return false;
        });

        rebuildTimerRows();
    }
}
