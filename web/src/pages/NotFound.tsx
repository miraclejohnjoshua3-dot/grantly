import { Link } from "react-router-dom";
import { EmptyState } from "../components/Bits";
import { LogoMark } from "../components/Logo";

export default function NotFound() {
  return (
    <div className="auth-wrap">
      <EmptyState icon={<LogoMark size={44} plain />} title="This page wandered off" action={<Link to="/" className="btn btn-primary">Go home</Link>}>
        The link may be old or mistyped.
      </EmptyState>
    </div>
  );
}
