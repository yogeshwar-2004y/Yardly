/**
 * Minimal logger abstraction. In the extension host, `attachSink` is wired to
 * a vscode.OutputChannel. In the CLI, it falls back to console output.
 * Kept vscode-free so it can be shared by the pre-commit CLI.
 */

type Sink = (line: string) => void;

class Logger {
  private sink: Sink = (line: string) => console.log(line);

  attachSink(sink: Sink): void {
    this.sink = sink;
  }

  private timestamp(): string {
    return new Date().toISOString().split('T')[1].replace('Z', '');
  }

  info(message: string): void {
    this.sink(`[${this.timestamp()}] INFO  ${message}`);
  }

  warn(message: string): void {
    this.sink(`[${this.timestamp()}] WARN  ${message}`);
  }

  error(message: string): void {
    this.sink(`[${this.timestamp()}] ERROR ${message}`);
  }
}

export const logger = new Logger();
