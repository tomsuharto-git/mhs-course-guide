// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { downloadMyData } = vi.hoisted(() => ({ downloadMyData: vi.fn() }));
vi.mock('@/lib/accounts/export', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/export')>()),
  downloadMyData,
}));

import { DownloadData } from './DownloadData';
import { DOWNLOAD_ERROR } from '@/lib/accounts/export';

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

describe('DownloadData', () => {
  it('explains what is in the file', () => {
    render(<DownloadData />);
    expect(screen.getByRole('button', { name: 'Download my data' })).toBeTruthy();
    expect(screen.getByText(/Plans, grades and GPA as a text file\. Photos aren't included\./)).toBeTruthy();
  });

  it('shows Preparing and disables the button while busy', async () => {
    let finish!: () => void;
    downloadMyData.mockReturnValue(new Promise<void>((r) => (finish = r)));
    render(<DownloadData />);
    fireEvent.click(screen.getByRole('button', { name: 'Download my data' }));
    const busy = screen.getByRole('button', { name: /Preparing/ }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(downloadMyData).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect((screen.getByRole('button', { name: 'Download my data' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the error and allows another try when it fails', async () => {
    downloadMyData.mockRejectedValueOnce(new Error(DOWNLOAD_ERROR));
    render(<DownloadData />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Download my data' })));
    expect(screen.getByRole('alert').textContent).toBe(DOWNLOAD_ERROR);
    downloadMyData.mockResolvedValueOnce(undefined);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Download my data' })));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('two clicks before the page updates start one download', async () => {
    let finish!: () => void;
    downloadMyData.mockReturnValue(new Promise<void>((r) => (finish = r)));
    render(<DownloadData />);
    const button = screen.getByRole('button', { name: 'Download my data' });
    act(() => {
      button.click();
      button.click();
    });
    expect(downloadMyData).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it('a throwing callback does not report a failed download', async () => {
    downloadMyData.mockResolvedValue(undefined);
    const onDone = vi.fn(() => {
      throw new Error('caller bug');
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<DownloadData onDownloaded={onDone} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Download my data' })));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('tells the caller when a download finished', async () => {
    downloadMyData.mockResolvedValue(undefined);
    const onDone = vi.fn();
    render(<DownloadData onDownloaded={onDone} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Download my data' })));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
