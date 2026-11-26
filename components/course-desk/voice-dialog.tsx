'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Mic } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TTS_PROVIDERS } from '@/lib/audio/constants';
import type { CourseDeskVoice } from '@/lib/course-desk/types';

import { courseDeskApi } from './client';

/**
 * 讲解视频的旁白音色。存在课程上，排产时整门课用同一个声音；
 * 已确认排产的条目要重做才会换声音（run 的 voice 在建 run 时固定）。
 */
const VOICE_PROVIDER_ID = 'qwen-tts';
const VOICE_MODEL_ID = 'qwen3-tts-flash';
const DEFAULT_VOICE_ID = 'Ethan';

const SPEED_OPTIONS = [
  { value: '0.85', label: '稍慢（0.85×）' },
  { value: '1', label: '正常（1.0×）' },
  { value: '1.15', label: '稍快（1.15×）' },
];

function voiceCatalog() {
  return TTS_PROVIDERS[VOICE_PROVIDER_ID].voices
    .filter((voice) => (voice.language ?? '').startsWith('zh'))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export function voiceLabel(voice: CourseDeskVoice | null): string {
  if (!voice) return '默认';
  const match = TTS_PROVIDERS[VOICE_PROVIDER_ID].voices.find((entry) => entry.id === voice.voiceId);
  const name = match?.name ?? voice.voiceId;
  return voice.speed === 1 ? name : `${name} · ${voice.speed}×`;
}

export function VoiceDialog({
  courseId,
  current,
  open,
  onOpenChange,
  onSaved,
}: {
  courseId: string;
  current: CourseDeskVoice | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const voices = useMemo(voiceCatalog, []);
  const [voiceId, setVoiceId] = useState(current?.voiceId ?? DEFAULT_VOICE_ID);
  const [speed, setSpeed] = useState(String(current?.speed ?? 1));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setVoiceId(current?.voiceId ?? DEFAULT_VOICE_ID);
    setSpeed(String(current?.speed ?? 1));
    setError(null);
  }, [open, current]);

  async function save(next: CourseDeskVoice | null) {
    setSaving(true);
    setError(null);
    try {
      await courseDeskApi.updateCourse(courseId, { narrationVoice: next });
      onOpenChange(false);
      await onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>旁白音色</DialogTitle>
          <DialogDescription>
            讲解视频的旁白用这一个声音读完整门课（{VOICE_MODEL_ID}
            ）。已经排产过的条目要重做才会换声音。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="course-voice">声音</Label>
            <Select value={voiceId} onValueChange={setVoiceId} disabled={saving}>
              <SelectTrigger id="course-voice">
                <SelectValue placeholder="选一个声音" />
              </SelectTrigger>
              <SelectContent>
                {voices.map((voice) => (
                  <SelectItem key={voice.id} value={voice.id}>
                    {voice.name}
                    {voice.gender === 'male'
                      ? ' · 男声'
                      : voice.gender === 'female'
                        ? ' · 女声'
                        : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="course-voice-speed">语速</Label>
            <Select value={speed} onValueChange={setSpeed} disabled={saving}>
              <SelectTrigger id="course-voice-speed">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SPEED_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            disabled={saving || current === null}
            onClick={() => void save(null)}
            title="清掉课程音色，回到 provider 默认声音"
          >
            用默认
          </Button>
          <Button
            type="button"
            disabled={saving}
            onClick={() =>
              void save({ providerId: VOICE_PROVIDER_ID, voiceId, speed: Number(speed) })
            }
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Mic className="size-4" />}
            保存音色
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
