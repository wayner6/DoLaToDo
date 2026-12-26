import type { ReactNode } from "react";
import { ToggleSwitch } from "./ToggleSwitch";

export function SettingGroup({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-group">
      {title ? <h3 className="settings-group-title">{title}</h3> : null}
      <div className="settings-card-list">{children}</div>
    </section>
  );
}

export function SettingRow({
  label,
  description,
  icon,
  htmlFor,
  children,
}: {
  label: string;
  description?: string;
  icon?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
}) {
  return (
    <div className="settings-row">
      {icon ? <span className="settings-row-icon">{icon}</span> : null}
      <div className="settings-row-text">
        {htmlFor ? (
          <label className="settings-row-title" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <div className="settings-row-title">{label}</div>
        )}
        {description ? (
          <div className="settings-row-desc">{description}</div>
        ) : null}
      </div>
      {children ? <div className="settings-row-control">{children}</div> : null}
    </div>
  );
}

export function SettingToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <SettingRow label={label} description={description}>
      <ToggleSwitch checked={checked} ariaLabel={label} onChange={onChange} />
    </SettingRow>
  );
}
