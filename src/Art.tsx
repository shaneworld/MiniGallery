// A stack of small prints, used only while the library is empty.
export function Prints() {
  return (
    <svg className="prints" viewBox="0 0 270 178" fill="none" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#afceca" />
          <stop offset="1" stopColor="#f9e4bf" />
        </linearGradient>
        <linearGradient id="lake" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#9bc5b9" />
          <stop offset="1" stopColor="#508f86" />
        </linearGradient>
        <filter id="shadow" x="-30%" y="-30%" width="170%" height="180%">
          <feDropShadow
            dx="0"
            dy="6"
            stdDeviation="6"
            floodColor="#192d26"
            floodOpacity=".18"
          />
        </filter>
        <path id="tree" d="M0 0l-4 11h2l-4 9h2l-4 9h16l-4-9h2l-4-9h2z" />
      </defs>
      <g transform="rotate(-15 95 90)" filter="url(#shadow)">
        <rect x="34" y="40" width="111" height="110" rx="5" fill="#fffcf4" />
        <path fill="#e2b588" d="M40 46h99v91H40z" />
        <circle cx="62" cy="73" r="13" fill="#ffe7bc" />
        <path fill="#b77454" d="M40 115l26-22 30 19 43-32v57H40z" />
        <path fill="#875545" d="M40 123l20-12 40 26H40z" />
      </g>
      <g transform="rotate(14 193 86)" filter="url(#shadow)">
        <rect x="128" y="30" width="103" height="116" rx="5" fill="#fffef9" />
        <path fill="#b3c6d3" d="M134 36h91v95h-91z" />
        <path d="M135 120l60-61 30 32v40h-90z" fill="#677e90" />
        <path d="M180 74l15-15 17 18-13-6-7 5-3-6z" fill="#f5f3e9" />
        <path d="M134 128l91-30v33h-91z" fill="#445e6c" />
      </g>
      <g filter="url(#shadow)" transform="rotate(-3 132 88)">
        <rect x="64" y="22" width="143" height="128" rx="6" fill="#fffefa" />
        <path d="M71 29h129v104H71z" fill="url(#sky)" />
        <circle cx="155" cy="57" r="16" fill="#fff3cf" />
        <path d="M71 77l30-20 35 26 38-18 26 14v29H71z" fill="#92b0a3" />
        <path d="M71 65l41 13 24 14 64-19v33H71z" fill="#608f7e" />
        <path d="M71 92h129v41H71z" fill="url(#lake)" />
        <path
          d="M139 96h30m-25 5h18m-32 9h22m-7 6h16"
          stroke="#ebe5c6"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path d="M71 81l29 9 24 9H71zm129-5l-14 9-21 8h35z" fill="#38695b" />
        <g fill="#174e46">
          <use href="#tree" x="79" y="70" />
          <use href="#tree" x="90" y="81" />
          <use href="#tree" x="97" y="87" />
          <use href="#tree" x="194" y="91" />
          <path d="M71 95l22 8 18 13 25 7 18 10H71zm129 6l-23 10-13 17-19 5h55z" />
        </g>
        <path
          d="M113 49q4 0 6 3 2-3 6-3m-1-5q3 0 4 2 1-2 4-2"
          stroke="#43685c"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}
