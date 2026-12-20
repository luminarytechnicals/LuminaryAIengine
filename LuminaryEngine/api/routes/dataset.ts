/**
 * Dataset API Routes
 *
 * GET    /v1/dataset/stats    — Dataset statistics
 * GET    /v1/dataset/export   — Export full dataset as JSON (JSONL-compatible)
 * DELETE /v1/dataset/:id      — Delete a specific entry (for GDPR-style right to delete)
 */

import { Router } from 'express'
import { tierGate } from '../middleware/tierGate'
import { getDataset, getDatasetStats } from '../lib/dataset'

export const datasetRoutes = Router()

datasetRoutes.get('/stats', (_req, res) => {
  res.json(getDatasetStats())
})

datasetRoutes.get('/export', tierGate('dataset:export'), (req, res, next) => {
  if (req.query.format === 'jsonl') return tierGate('dataset:jsonl')(req, res, next)
  next()
}, (req, res) => {
  const format = req.query.format || 'json'
  const dataset = getDataset()

  if (format === 'jsonl') {
    // JSONL format — one JSON object per line, ideal for HF Datasets
    res.setHeader('Content-Type', 'application/x-ndjson')
    res.setHeader('Content-Disposition', 'attachment; filename="g0dm0d3-dataset.jsonl"')
    const lines = dataset.map(entry => JSON.stringify(entry))
    res.send(lines.join('\n') + '\n')
  } else {
    // Standard JSON array
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Content-Disposition', 'attachment; filename="g0dm0d3-dataset.json"')
    res.json({
      metadata: {
        name: 'LUMINARY AI Research Dataset',
        description: 'Opt-in collection of LLM interactions with AutoTune, Parseltongue, and ULTRAPLINIAN pipeline metadata.',
        license: 'AGPL-3.0',
        source: 'https://huggingface.co/datasets/pliny-the-prompter/g0dm0d3',
        exported_at: new Date().toISOString(),
        total_entries: dataset.length,
      },
      data: dataset,
    })
  }
})

// Dataset records do not currently carry a verifiable submitting-key owner.
// Deletion is intentionally disabled until ownership-aware consent records exist.
datasetRoutes.delete('/:id', (_req, res) => {
  res.status(403).json({ error: 'Dataset deletion is temporarily unavailable until record ownership can be verified.' })
})
