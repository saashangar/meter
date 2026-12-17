// Fare, the taxi droid. Small in the top bar, standing on sign in, and lying
// back off duty when nothing needs you.

export function DroidSmall() {
  return (
    <svg className="droid" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="18.4" y="8" width="3.2" height="6" fill="#1B1915" />
      <rect x="11.5" y="0.5" width="17" height="10" rx="4.8" fill="#1B1915" />
      <rect x="14.3" y="2.9" width="11.4" height="5.2" rx="2.6" fill="#FFC524" />
      <rect x="1.8" y="20.5" width="6" height="10" rx="3" fill="#1B1915" />
      <rect x="32.2" y="20.5" width="6" height="10" rx="3" fill="#1B1915" />
      <circle cx="20" cy="25.5" r="14.5" fill="#FFC524" />
      <rect x="8.5" y="18" width="23" height="14" rx="7" fill="#1B1915" />
      <circle className="eye" cx="15.3" cy="25" r="3.1" fill="#FFFDF8" />
      <circle className="eye" cx="24.7" cy="25" r="3.1" fill="#FFFDF8" />
    </svg>
  );
}

export function DroidReady() {
  return (
    <svg className="ready" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="18.4" y="8" width="3.2" height="6" fill="#1B1915" />
      <rect x="11.5" y=".5" width="17" height="10" rx="4.8" fill="#1B1915" />
      <rect x="14.3" y="2.9" width="11.4" height="5.2" rx="2.6" fill="#FFC524" />
      <rect x="1.8" y="20.5" width="6" height="10" rx="3" fill="#1B1915" />
      <rect x="32.2" y="20.5" width="6" height="10" rx="3" fill="#1B1915" />
      <circle cx="20" cy="25.5" r="14.5" fill="#FFC524" />
      <rect x="8.5" y="18" width="23" height="14" rx="7" fill="#1B1915" />
      <circle className="eye" cx="15.3" cy="25" r="3.1" fill="#FFFDF8" />
      <circle className="eye" cx="24.7" cy="25" r="3.1" fill="#FFFDF8" />
    </svg>
  );
}

export function DroidOffDuty() {
  return (
    <svg className="offduty" viewBox="0 -28 240 172" role="img" aria-label="The taxi droid leaning back, off duty, with its roof light dimmed">
      <ellipse cx="124" cy="134" rx="108" ry="8" fill="#F2EDE2" />
      <g fill="none" stroke="#1B1915" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round">
        <path d="M112 116 156 100 198 124" />
        <path d="M108 124 154 124 196 107" />
      </g>
      <rect x="189" y="106" width="19" height="31" rx="9.5" fill="#FFC524" transform="rotate(12 198 122)" />
      <rect x="188" y="84" width="19" height="31" rx="9.5" fill="#FFC524" transform="rotate(27 197 100)" />
      <g transform="rotate(-19 100 120)">
        <g fill="none" stroke="#1B1915" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round">
          <path d="M82 84 46 57 72 29" />
          <path d="M118 84 154 57 128 29" />
        </g>
        <rect x="72" y="66" width="56" height="64" rx="26" fill="#FFC524" />
        <rect x="84" y="87" width="32" height="17" rx="8.5" fill="#1B1915" />
        <circle cx="93" cy="95.5" r="3.4" fill="#5E584C" />
        <circle cx="100" cy="95.5" r="3.4" fill="#5E584C" />
        <circle cx="107" cy="95.5" r="3.4" fill="#5E584C" />
        <rect x="96" y="0" width="8" height="15" fill="#1B1915" />
        <rect x="78" y="-19" width="44" height="25" rx="12" fill="#1B1915" />
        <rect x="85" y="-12.5" width="30" height="12" rx="6" fill="#CFC5AE" />
        <rect x="57" y="32" width="15" height="26" rx="7.5" fill="#1B1915" />
        <rect x="128" y="32" width="15" height="26" rx="7.5" fill="#1B1915" />
        <circle cx="100" cy="43" r="36" fill="#FFC524" />
        <rect x="72" y="25" width="56" height="34" rx="17" fill="#1B1915" />
        <path className="eye" d="M80.5 40h15a7.5 7.5 0 0 1-15 0Z" fill="#FFFDF8" />
        <path className="eye" d="M104.5 40h15a7.5 7.5 0 0 1-15 0Z" fill="#FFFDF8" />
      </g>
    </svg>
  );
}
