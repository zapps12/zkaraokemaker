import logo from "@/assets/zkaraoke-logo-new.png.asset.json";

export function Logo({ className = "h-10" }: { className?: string }) {
  return <img src={logo.url} alt="ZKARAOKE Maker" className={className} />;
}
