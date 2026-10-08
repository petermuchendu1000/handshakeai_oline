import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger';
export type ButtonSize = 'md' | 'sm';

type CommonProps = {
  /** One solid primary per viewport (blueprint M §0.3). Secondary = outline, tertiary = text. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  iconStart?: IconName | undefined;
  iconEnd?: IconName | undefined;
  children: ReactNode;
};

export type ButtonProps = CommonProps &
  ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
export type ButtonLinkProps = CommonProps &
  AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

function classes(
  variant: ButtonVariant,
  size: ButtonSize,
  fullWidth: boolean,
  className?: string,
): string {
  return cx(
    'pa-button',
    `pa-button--${variant}`,
    `pa-button--${size}`,
    fullWidth && 'pa-button--full',
    className,
  );
}

function Content({
  iconStart,
  iconEnd,
  children,
}: Pick<CommonProps, 'iconStart' | 'iconEnd' | 'children'>) {
  return (
    <>
      {iconStart ? <Icon name={iconStart} size={20} /> : null}
      <span className="pa-button__label">{children}</span>
      {iconEnd ? <Icon name={iconEnd} size={20} /> : null}
    </>
  );
}

/**
 * Rectangular button (6px radius). Renders an <a> when `href` is given, so navigation
 * works without JavaScript. Native <button> defaults to type="button"; pass
 * type="submit" for progressive-enhancement forms (AP8).
 */
export function Button(props: ButtonProps | ButtonLinkProps) {
  if (props.href !== undefined) {
    const {
      variant = 'primary',
      size = 'md',
      fullWidth = false,
      iconStart,
      iconEnd,
      children,
      className,
      ...rest
    } = props;
    return (
      <a className={classes(variant, size, fullWidth, className)} {...rest}>
        <Content iconStart={iconStart} iconEnd={iconEnd}>
          {children}
        </Content>
      </a>
    );
  }
  const {
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    iconStart,
    iconEnd,
    children,
    className,
    type = 'button',
    ...rest
  } = props;
  return (
    <button type={type} className={classes(variant, size, fullWidth, className)} {...rest}>
      <Content iconStart={iconStart} iconEnd={iconEnd}>
        {children}
      </Content>
    </button>
  );
}
