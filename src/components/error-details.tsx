export default function ErrorDetails({ message }: { message: string }) {
  return (
    <details className="status-error-details">
      <summary>Details</summary>
      <pre>{message}</pre>
    </details>
  );
}
