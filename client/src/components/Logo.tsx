import React from "react";
import { Link } from "react-router-dom";

interface LogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "symbol" | "wordmark";
  showText?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  asLink?: boolean;
  to?: string;
  className?: string;
}

export const LogoIcon: React.FC<{ size?: "sm" | "md" | "lg"; className?: string }> = ({
  size = "md",
  className = "",
}) => {
  const sizes = {
    sm: "h-8 w-8",
    md: "h-9 w-9",
    lg: "h-12 w-12",
  };

  return (
    <img
      src="/brand/gitcollab-symbol.png"
      alt="GitCollab"
      className={`shrink-0 object-contain transition-transform duration-200 group-hover:scale-105 ${sizes[size]} ${className}`}
    />
  );
};

export const MascotLogo: React.FC<{ size?: "sm" | "md" | "lg"; className?: string }> = ({
  size = "sm",
  className = "",
}) => {
  const sizes = {
    sm: "h-8 w-8",
    md: "h-10 w-10",
    lg: "h-12 w-12",
  };

  return (
    <img
      src="/brand/gitcollab-mascot.png"
      alt=""
      aria-hidden="true"
      className={`shrink-0 object-contain transition-transform duration-200 group-hover:scale-105 ${sizes[size]} ${className}`}
    />
  );
};

export const LogoWordmark: React.FC<{ size?: "sm" | "md" | "lg"; className?: string }> = ({
  size = "md",
  className = "",
}) => {
  const sizes = {
    sm: "h-6 w-auto",
    md: "h-8 w-auto",
    lg: "h-11 w-auto",
  };

  return (
    <img
      src="/brand/gitcollab-logo.png"
      alt="GitCollab"
      className={`shrink-0 object-contain ${sizes[size]} ${className}`}
    />
  );
};

export const Logo: React.FC<LogoProps> = ({
  size = "md",
  variant = "symbol",
  showText = true,
  asLink = false,
  to = "/",
  className = "",
}) => {
  const content =
    variant === "wordmark" ? (
      <LogoWordmark size={size} className={className} />
    ) : (
      <div className={`group flex items-center gap-2.5 ${className}`}>
        <LogoIcon size={size} />
        {showText && (
          <span className="text-[16px] font-bold tracking-tight text-[#21180F]">
            GitCollab
          </span>
        )}
      </div>
    );

  if (asLink) {
    return (
      <Link
        to={to}
        className="inline-flex items-center rounded-xl transition hover:opacity-90"
        aria-label="GitCollab home"
      >
        {content}
      </Link>
    );
  }

  return content;
};

export default Logo;
