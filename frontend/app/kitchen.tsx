import { useEffect, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import skillet from "./skillet.png";
import "./kitchen.css";

const ingredients = [
  ["leaf", 142, -99, -41, 205],
  ["tomato", 211, -171, -58, -163],
  ["mushroom", 283, -138, 52, 170],
  ["pepper", 318, -92, 71, 204],
  ["leaf", 225, -183, 36, -220],
  ["tomato", 265, -91, -35, 260],
  ["pepper", 168, -130, 36, -195],
  ["leaf", 338, -152, 97, 186],
  ["tomato", 126, -123, -88, 173],
] as const;

function Ingredient({ name }: { name: (typeof ingredients)[number][0] }) {
  switch (name) {
    case "leaf":
      return (
        <g stroke="#c6d67e" strokeWidth="1.5">
          <path fill="#62933d" d="M-25 7Q-12-22 25-9Q13 19-25 7Z" />
          <path fill="#326833" d="M-25 7Q0 3 25-9Q13 19-25 7Z" />
          <path
            fill="none"
            d="M-12 5l4-13M-4 3l8-14M4 0l11-10M-8 4l10 3M2 1l9 1"
          />
        </g>
      );
    case "tomato":
      return (
        <g>
          <ellipse
            rx="23"
            ry="17"
            fill="#961e12"
            stroke="#fe9155"
            strokeWidth="1.5"
          />
          <ellipse
            cy="-4"
            rx="22"
            ry="14"
            fill="#ef4425"
            stroke="#ffaf66"
            strokeWidth="2"
          />
          <path
            fill="#b02013"
            d="M-16-5Q-11-18-3-10L-6 2Q-14 3-16-5M4-12Q16-14 17-3Q9 5 5 0Z"
          />
          <path
            fill="none"
            stroke="#ffcd75"
            strokeWidth="2"
            strokeLinecap="round"
            d="M-11-6l4 2m-5 3l4-1M8-7l3-1M7-3l5 2M0-12v13m-11 5q10 5 20 0"
          />
        </g>
      );
    case "mushroom":
      return (
        <g stroke="#6b331a" strokeWidth="2">
          <path
            d="M-22 0C-22-25 17-25 22 0Q15 11-22 0"
            fill="#d78a45"
            stroke="#ffd99d"
          />
          <ellipse rx="22" ry="7" fill="#864026" stroke="#ecc18a" />
          <path d="M-6-3Q-3 6-10 15Q0 21 9 15Q5 7 6-3Z" fill="#f3d9aa" />
          <path
            stroke="#ffe0a2"
            d="M-17-7q5-8 16-8m-13 9q6-5 9-5M-15 0l4 3M13 0l-3 4"
            fill="none"
          />
        </g>
      );
    case "pepper":
      return (
        <g fill="none" strokeLinecap="round">
          <path stroke="#d57713" strokeWidth="12" d="M-24-9Q-10 23 22-4" />
          <path stroke="#ffcc41" strokeWidth="8" d="M-24-11Q-10 19 22-6" />
          <path stroke="#fff1b1" strokeWidth="2" d="M-21-9Q-12 7-2 5" />
        </g>
      );
  }
}

export function Kitchen({ flare = false }: { flare?: boolean }) {
  const [paused, pause] = useState(false);
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    pause(reduce.matches || localStorage.getItem("kitchen-motion") === "off");
  }, []);
  return (
    <div
      className={
        "kitchen" +
        (paused ? " paused" : "") +
        (flare && !paused ? " kitchen-ignition" : "")
      }
    >
      <svg viewBox="0 0 620 400" aria-hidden="true" className="skillet">
        <ellipse
          cx="244"
          cy="370"
          rx="172"
          ry="13"
          fill="#041e18"
          opacity=".55"
        />
        <g className="stove">
          <ellipse
            cx="224"
            cy="359"
            rx="131"
            ry="15"
            fill="#e86b25"
            opacity=".35"
            style={{ filter: "blur(8px)" }}
          />
          <g className="stove-flames">
            {Array.from({ length: 11 }, (_, i) => (
              <g key={i} transform={"translate(" + (112 + i * 23) + " 361)"}>
                <g
                  className="fire"
                  style={{
                    animationDelay: -i * 0.18 + "s",
                    animationDuration: 0.22 + (i % 4) * 0.052 + "s",
                  }}
                >
                  <path
                    d="M-12 0Q-26 -21-9 -44Q-9 -32-4 -29Q3 -57-5 -81Q27 -60 15 -31Q23 -34 22 -44Q27 -19 13 0Z"
                    fill="#ea5421"
                  />
                  <path
                    d="M-8 0C-14 -14 3 -22 1 -39C17 -16 7 -13 14 0Z"
                    fill="#ffbf3e"
                  />
                </g>
              </g>
            ))}
          </g>
          <rect
            x="82"
            y="357"
            width="286"
            height="10"
            rx="5"
            fill="#102c25"
            stroke="#dc9850"
            strokeWidth="2"
          />
          <path d="M102 357H349" stroke="#ffe0a4" strokeWidth="2" />
        </g>
        {[110, 180, 255, 325].map((x, i) => (
          <g key={x} transform={"translate(" + x + " 182)"}>
            <path
              d="M0 0 C-38 -28 42 -57 0 -94S12 -153 10 -162"
              className="steam"
              style={{ animationDelay: -i * 0.83 + "s" }}
            />
          </g>
        ))}
        <g className="pan">
          <image href={skillet.src} x="40" y="130" width="556" height="222" />
        </g>
        <g transform="translate(129 341) rotate(-17)">
          <g className="lick">
            <path
              d="M0 0C-46 -15 -63 -58 -50 -90Q-43 -52 -20 -47Q-25 -78 -10 -93Q-19 -41 18 -33L10 -56Q41 -34 41 -8Q11 -18 0 0"
              fill="#eb5222"
            />
            <path
              d="M0 -3Q-41 -22 -39 -57Q-30 -30 -13 -33L-10 -48Q-8 -28 20 -21Z"
              fill="#ffbe44"
            />
          </g>
        </g>
        {ingredients.map(([name, x, y, drift, spin], i) => (
          <g key={i} transform={"translate(" + x + " 218)"}>
            <g
              className="toss"
              style={
                {
                  "--dx": drift + "px",
                  "--dy": y + "px",
                  "--turn": spin + "deg",
                  "--wait": -1.32 + (i % 4) * 0.085 + "s",
                } as CSSProperties
              }
            >
              <Ingredient name={name} />
            </g>
          </g>
        ))}
        {Array.from({ length: 28 }, (_, i) => (
          <g
            key={i}
            transform={
              "translate(" +
              (48 + ((i * 83) % 395)) +
              " " +
              (150 + ((i * 29) % 109)) +
              ")"
            }
          >
            <ellipse
              className="spice"
              rx={1 + (i % 3)}
              ry={2 + (i % 4)}
              fill={["#ffc557", "#fcf0bd", "#f97032", "#9ab35e"][i % 4]}
              style={{
                animationDelay: -i * 0.28 + "s",
                animationDuration: 1.65 + (i % 6) * 0.24 + "s",
              }}
            />
          </g>
        ))}
        {[
          [52, 141],
          [429, 83],
          [537, 267],
          [91, 54],
        ].map(([x, y], i) => (
          <g key={i} transform={"translate(" + x + " " + y + ")"}>
            <path
              className="glint"
              fill="#ffdd86"
              d="M0-16Q1-1 13 0Q1 1 0 16Q-1 1-13 0Q-1-1 0-16"
              style={{ animationDelay: -i * 0.47 + "s" }}
            />
          </g>
        ))}
      </svg>
      <button
        type="button"
        className="motion-toggle"
        onClick={() => {
          localStorage.setItem("kitchen-motion", paused ? "on" : "off");
          pause(!paused);
        }}
        aria-label={paused ? "Włącz animację" : "Wstrzymaj animację"}
        title={paused ? "Włącz animację" : "Wstrzymaj animację"}
      >
        {paused ? <Play /> : <Pause />}
      </button>
    </div>
  );
}

const loginFlameHeights = [
  0.8, 1.08, 0.73, 1.2, 0.88, 1.14, 0.78, 1.2, 0.9, 1.06, 0.76, 1.14, 0.87,
];

export function LoginFlames() {
  const silhouette =
    "M-100 0C-108-62-44-48-65-111C-28-102-23-74-28-62C-45-131 25-164-1-246C59-201 74-149 44-95C73-109 86-124 78-152C128-112 73-40 103 0Z";
  return (
    <div className="login-fire-band" aria-hidden="true">
      <svg viewBox="0 0 1200 300" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id="login-fire-edge" x2="0" y2="1">
            <stop stopColor="#f03a16" stopOpacity=".84" />
            <stop offset=".48" stopColor="#f65b19" />
            <stop offset="1" stopColor="#ffba38" />
          </linearGradient>
          <linearGradient id="login-fire-core" x2="0" y2="1">
            <stop stopColor="#ff9327" stopOpacity=".1" />
            <stop offset=".58" stopColor="#ffc552" stopOpacity=".92" />
            <stop offset="1" stopColor="#fff0ac" />
          </linearGradient>
        </defs>
        {loginFlameHeights.map((height, index) => (
          <g
            key={index}
            transform={`translate(${index * 100} 300) scale(${index % 2 ? 1 : -1} ${height})`}
          >
            <g
              className="login-fire-tongue"
              style={{ animationDelay: `${(index * 37) % 115}ms` }}
            >
              <path d={silhouette} fill="url(#login-fire-edge)" />
              <path
                d={silhouette}
                transform="scale(.67 .7)"
                fill="url(#login-fire-core)"
              />
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}
