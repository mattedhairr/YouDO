import { GraduationCap } from 'lucide-react';
import type { GoalExam } from '../types';
import Toggle from './Toggle';

interface Props {
  exam: GoalExam | undefined;
  onChange: (exam: GoalExam | undefined) => void;
  /** The exam day (the goal's end date), for the result date's lower bound. */
  examDate: string;
}

const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The goal editor's exam part (top-level goals only): the switch and, when on,
 * the result date or "Not known yet". Loaded with the sheet, never at startup.
 */
export default function ExamFields({ exam, onChange, examDate }: Props) {
  const on = Boolean(exam);
  const result = exam?.resultDate ?? '';
  const unknown = on && !result;
  const resultTooEarly = Boolean(result && examDate && result < examDate);
  return (
    <div data-tour="exam-switch" className="bg-surface border border-subtle rounded-2xl overflow-hidden shadow-sm">
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <span className="w-7 h-7 rounded-lg grid place-items-center bg-primary-soft text-primary shrink-0">
          <GraduationCap size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-content-primary">This is an exam</p>
          <p className="text-[11px] text-content-secondary leading-snug">YouDO wishes you luck and asks about the result</p>
        </div>
        <Toggle checked={on} label="This is an exam" onChange={() => onChange(on ? undefined : { ...(exam ?? {}) })} />
      </div>
      {on && (
        <div className="border-t border-subtle px-3.5 pt-2.5 pb-3">
          {!examDate && <p className="text-[11px] font-semibold text-primary leading-snug mb-2">Set the exam date above, so YouDO knows when to wish you luck.</p>}
          <label htmlFor="exam-result-date" className="text-[10px] font-bold uppercase tracking-wider text-content-muted block mb-1.5">Result date</label>
          <div className="flex items-center gap-2">
            <input
              id="exam-result-date"
              type="date"
              min={examDate || undefined}
              value={result}
              onChange={(e) => onChange({ ...exam, resultDate: e.target.value || undefined, askOn: undefined })}
              className={`flex-1 min-w-0 h-10 px-2.5 bg-elevated border border-subtle rounded-xl text-[13px] font-medium text-content-primary outline-none focus:border-primary transition ${unknown ? 'opacity-40' : ''}`}
            />
            <button
              type="button"
              aria-pressed={unknown}
              onClick={() => onChange({ ...exam, resultDate: undefined })}
              className={`h-10 px-3 rounded-xl border text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${unknown ? 'border-primary bg-primary-soft text-content-primary' : 'border-subtle bg-elevated text-content-secondary'}`}
            >
              <span aria-hidden className={`w-3.5 h-3.5 rounded-[4px] border grid place-items-center text-[9px] leading-none ${unknown ? 'bg-primary border-primary text-on-primary' : 'border-subtle'}`}>{unknown ? '✓' : ''}</span>
              Not known yet
            </button>
          </div>
          <p className={`text-[11px] mt-1.5 leading-snug ${resultTooEarly ? 'text-error' : 'text-content-muted'}`}>
            {resultTooEarly
              ? 'The result date is before the exam date.'
              : result
                ? `YouDO will ask about the result on ${Number(result.slice(8, 10))} ${FULL_MONTHS[Number(result.slice(5, 7)) - 1]}.`
                : 'YouDO will ask every 2 weeks after the exam until you tell it.'}
          </p>
        </div>
      )}
    </div>
  );
}

