import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import { formatDuration } from './format';

export type WorkLogMeterProps = {
  elapsedSeconds: number;
  estimate: { minSeconds: number; maxSeconds: number };
  paused?: boolean;
  /** Link to the monitoring policy (M-11 "Output, not keystrokes"). */
  policyHref?: string;
  className?: string;
};

/**
 * Work log meter (W §0.4, C9, P5): elapsed vs an estimate range. Calm: ink fill to the upper
 * estimate, then a hatched `notice` fill labelled "Over estimate: still paid". Never red,
 * never a countdown. role="meter" with a text value; it never announces each minute.
 */
export function WorkLogMeter({
  elapsedSeconds,
  estimate,
  paused = false,
  policyHref,
  className,
}: WorkLogMeterProps) {
  const minutes = Math.floor(elapsedSeconds / 60);
  const minE = Math.round(estimate.minSeconds / 60);
  const maxE = Math.round(estimate.maxSeconds / 60);
  const scaleMax = Math.max(estimate.maxSeconds, elapsedSeconds) || 1;
  const within = Math.min(elapsedSeconds, estimate.maxSeconds) / scaleMax;
  const over =
    elapsedSeconds > estimate.maxSeconds ? (elapsedSeconds - estimate.maxSeconds) / scaleMax : 0;
  const isOver = over > 0;
  const valueText = `${minutes} minutes, estimate ${minE} to ${maxE}${isOver ? ', over estimate, still paid' : ''}${paused ? ', paused' : ''}`;
  return (
    <div className={cx('pa-worklog', paused && 'pa-worklog--paused', className)}>
      <span className="pa-worklog__label">{msg('component.workLog.label')}</span>
      <span className="pa-worklog__elapsed pa-mono">{formatDuration(elapsedSeconds)}</span>
      <span
        className="pa-worklog__track"
        role="meter"
        aria-label={msg('component.workLog.label')}
        aria-valuemin={0}
        aria-valuemax={Math.round(scaleMax / 60)}
        aria-valuenow={minutes}
        aria-valuetext={valueText}
      >
        <span className="pa-worklog__fill" style={{ width: `${within * 100}%` }} />
        {isOver ? <span className="pa-worklog__over" style={{ width: `${over * 100}%` }} /> : null}
      </span>
      <span className="pa-worklog__estimate">
        {msg('component.workLog.estimate', { min: minE, max: maxE })}
      </span>
      {isOver ? <span className="pa-worklog__note">{msg('component.workLog.over')}</span> : null}
      {paused ? (
        <span className="pa-worklog__note">
          <Icon name="pause" size={16} /> {msg('component.workLog.paused')}
        </span>
      ) : null}
      {policyHref ? (
        <a href={policyHref} className="pa-link pa-worklog__policy">
          <Icon name="info" size={16} />
          <span className="pa-visually-hidden">What the Work log counts</span>
        </a>
      ) : null}
    </div>
  );
}
