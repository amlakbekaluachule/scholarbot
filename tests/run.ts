/**
 * Entry point for the learning-engine unit tests.
 *
 * Run with:  npm test
 * (ts-node with CommonJS output; the app itself is bundled by Next.js.)
 *
 * Each imported module registers its cases with the harness as a side
 * effect; `runAll` then executes them in registration order.
 */

import { runAll } from './harness'

import './learning/srs.test'
import './learning/quiz.test'
import './learning/cloze.test'
import './learning/bkt.test'
import './learning/calibration.test'
import './learning/irt.test'
import './learning/graph.test'
import './learning/retrieval.test'
import './learning/grounded.test'
import './learning/analytics.test'
import './learning/optimizer.test'
import './learning/remediation.test'
import './learning/transfer.test'
import './learning/payload.test'
import './learning/store.test'
import './rate-limit.test'

runAll()
  .then((failures) => {
    process.exit(failures === 0 ? 0 : 1)
  })
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
