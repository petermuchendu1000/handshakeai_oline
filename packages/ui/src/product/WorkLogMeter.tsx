import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import { formatDuration } from './format';

const round = (n: number): number => Math.round(n * 100) / 100;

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
        {/* SVG geometry attributes, not inline styles, so the strict style-src CSP holds. */}
        <svg
          className="pa-worklog__svg"
          viewBox="0 0 100 8"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <rect className="pa-worklog__fill" x="0" y="0" width={round(within * 100)} height="8" />
          {isOver ? (
            <>
              <rect
                className="pa-worklog__over"
                x={round(within * 100)}
                y="0"
                width={round(over * 100)}
                height="8"
              />
              {Array.from({ length: Math.ceil((over * 100) / 3) }, (_, i) => (
                <rect
                  key={i}
                  className="pa-worklog__hatch"
                  x={round(within * 100 + i * 3)}
                  y="0"
                  width={round(Math.min(1.5, over * 100 - i * 3))}
                  height="8"
                />
              ))}
            </>
          ) : null}
        </svg>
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
