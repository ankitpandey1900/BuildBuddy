import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
          default: "var(--accent-default)",
          hover: "var(--accent-hover)",
          subtle: "var(--accent-subtle)",
          text: "var(--accent-text)",
          contrast: "var(--accent-contrast)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // Workbench token aliases
        canvas: "var(--bg-canvas)",
        surface: "var(--bg-surface)",
        sidebar: "var(--bg-sidebar)",
        subtle: "var(--bg-subtle, var(--bg-elevated))",
        elevated: "var(--bg-elevated)",
        hover: "var(--bg-hover)",
        active: "var(--bg-active)",
        
        "text-primary": "var(--text-primary)",
        "text-secondary": "var(--text-secondary)",
        "text-muted": "var(--text-muted)",
        "text-faint": "var(--text-faint)",
        
        "border-subtle": "var(--border-subtle)",
        "border-default": "var(--border-default)",
        "border-strong": "var(--border-strong)",
        "border-focus": "var(--border-focus)",
        
        status: {
          success: {
            bg: "var(--status-success-bg)",
            text: "var(--status-success-text)",
          },
          warning: {
            bg: "var(--status-warning-bg)",
            text: "var(--status-warning-text)",
          },
          danger: {
            bg: "var(--status-danger-bg)",
            text: "var(--status-danger-text)",
            border: "var(--status-danger-border)",
          },
        },

        domain: {
          frontend: {
            bg: "var(--domain-frontend-bg)",
            border: "var(--domain-frontend-border)",
          },
          backend: {
            bg: "var(--domain-backend-bg)",
            border: "var(--domain-backend-border)",
          },
          database: {
            bg: "var(--domain-database-bg)",
            border: "var(--domain-database-border)",
          },
          shared: {
            bg: "var(--domain-shared-bg)",
            border: "var(--domain-shared-border)",
          },
          config: {
            bg: "var(--domain-config-bg)",
            border: "var(--domain-config-border)",
          },
          external: {
            bg: "var(--domain-external-bg)",
            border: "var(--domain-external-border)",
          },
        },
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Text"',
          '"Inter Variable"',
          '"Segoe UI Variable"',
          '"Segoe UI"',
          "system-ui",
          "sans-serif",
        ],
        mono: [
          '"SF Mono"',
          '"Cascadia Code"',
          "Consolas",
          "Menlo",
          "Monaco",
          "monospace",
        ],
      },
      fontSize: {
        micro: ["11px", { lineHeight: "14px" }],
        caption: ["11px", { lineHeight: "14px" }],
        meta: ["12px", { lineHeight: "16px" }],
        body: ["13px", { lineHeight: "18px" }],
        "body-md": ["13px", { lineHeight: "18px" }],
        subheading: ["15px", { lineHeight: "20px", letterSpacing: "-0.01em" }],
        heading: ["20px", { lineHeight: "25px", letterSpacing: "-0.017em" }],
        title: ["22px", { lineHeight: "28px", letterSpacing: "-0.02em" }],
        display: ["28px", { lineHeight: "34px", letterSpacing: "-0.022em" }],
      },
      borderRadius: {
        none: "0px",
        sm: "6px",
        md: "8px",
        lg: "12px",
        xl: "14px",
      },
      boxShadow: {
        menu: "var(--shadow-menu)",
        modal: "var(--shadow-modal)",
      },
      transitionDuration: {
        DEFAULT: "150ms",
      },
      transitionTimingFunction: {
        DEFAULT: "cubic-bezier(0.25, 0.1, 0.25, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
