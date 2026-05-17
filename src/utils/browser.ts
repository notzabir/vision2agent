import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

export async function openBrowser(url: string): Promise<void> {
  const platform = process.platform;
  try {
    if (platform === 'win32') {
      await execAsync(`start "" "${url}"`, { shell: 'cmd.exe' });
    } else if (platform === 'darwin') {
      await execAsync(`open "${url}"`);
    } else {
      await execAsync(`xdg-open "${url}"`);
    }
  } catch (err) {
    console.error('[vision2agent] Could not open browser:', err);
  }
}
