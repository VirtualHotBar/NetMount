import { useEffect, useState } from 'react'
import { rcloneInfo } from '../../services/rclone'
import { hooks } from '../../services/hook'
import { RcloneTransferItem } from '../../type/rclone/stats'
import {
  Card,
  Descriptions,
  List,
  Progress,
  Space,
  Typography,
  Alert,
  Button,
  Message,
} from '@arco-design/web-react'
import { formatETA, formatSize } from '../../utils'
import { NoData_module } from '../other/noData'
import { useTranslation } from 'react-i18next'
import { openlistInfo } from '../../services/openlist'
import {
  expediteVfsUploads,
  getVfsUploadQueues,
  summarizeVfsQueues,
} from '../../services/storage/VfsQueueService'
import type { VfsQueueGroup } from '../../services/storage/VfsQueueService'

function Transmit_page() {
  const { t } = useTranslation()
  const [transmitList, setTransmitList] = useState<RcloneTransferItem[]>([])
  const [vfsQueues, setVfsQueues] = useState<VfsQueueGroup[]>([])
  const [vfsAmbiguous, setVfsAmbiguous] = useState<string[]>([])
  const [vfsUnavailable, setVfsUnavailable] = useState<string[]>([])
  const [expediting, setExpediting] = useState(false)

  useEffect(() => {
    hooks.upStats = () => {
      if (rcloneInfo.stats.transferring) {
        setTransmitList(rcloneInfo.stats.transferring)
      } else {
        setTransmitList([])
      }
    }
    hooks.upStats()
  }, [])

  useEffect(() => {
    let cancelled = false
    let running = false

    const refresh = async () => {
      if (running) return
      running = true
      try {
        const result = await getVfsUploadQueues()
        if (!cancelled) {
          setVfsQueues(result.groups)
          setVfsAmbiguous(result.ambiguous)
          setVfsUnavailable(result.unavailable)
        }
      } finally {
        running = false
      }
    }

    refresh()
    const timer = window.setInterval(refresh, 2000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  const vfsSummary = summarizeVfsQueues(vfsQueues)

  return (
    <div style={{ margin: '0' }}>
      <Card style={{}} title={t('overview')} bordered={false}>
        <Space direction="vertical" style={{ width: '100%' }}>
          {transmitList.length > 0 &&
            rcloneInfo.stats.realSpeed === 0 &&
            rcloneInfo.stats.speed === 0 && (
              <Alert
                style={{ margin: '0.1rem' }}
                type="info"
                content={t('unable_to_obtain_transmission_speed')}
              />
            )}

          {rcloneInfo.stats.bytes > 0 && (
            <Progress percent={~~((rcloneInfo.stats.bytes / rcloneInfo.stats.totalBytes) * 100)} />
          )}
          <Descriptions
            colon=" :"
            data={[
              {
                label: t('speed'),
                value: `${formatSize(rcloneInfo.stats.realSpeed!)}/s`,
              },

              {
                label: t('size'),
                value: `${formatSize(rcloneInfo.stats.bytes)}/${formatSize(rcloneInfo.stats.totalBytes)}`,
              },

              ...(rcloneInfo.stats.transferTime > 0
                ? [
                    {
                      label: t('used_time'),
                      value: formatETA(rcloneInfo.stats.transferTime),
                    },
                  ]
                : []),
              ...(Number(rcloneInfo.stats.eta) > 0
                ? [
                    {
                      label: t('eta'),
                      value: formatETA(rcloneInfo.stats.eta!),
                    },
                  ]
                : []),
              ...(Number(rcloneInfo.stats.totalTransfers) > 0
                ? [
                    {
                      label: t('transferred'),
                      value: rcloneInfo.stats.totalTransfers,
                    },
                  ]
                : []),
            ]}
          />
        </Space>
      </Card>

      {(vfsSummary.files > 0 || vfsAmbiguous.length > 0 || vfsUnavailable.length > 0) && (
        <Card title={t('vfs_queue_title')} bordered={false}>
          <Space direction="vertical" style={{ width: '100%' }}>
            {vfsAmbiguous.length > 0 && (
              <Alert
                type="warning"
                content={`${t('vfs_queue_ambiguous')} ${vfsAmbiguous.join(', ')}`}
              />
            )}
            {vfsUnavailable.length > 0 && (
              <Alert
                type="warning"
                content={`${t('vfs_queue_unavailable')} ${vfsUnavailable.join(', ')}`}
              />
            )}
            {vfsSummary.files > 0 && <Alert type="info" content={t('vfs_queue_hint')} />}
            {vfsSummary.files > 0 && <Button
              size="small"
              loading={expediting}
              disabled={vfsSummary.files === vfsSummary.uploading}
              onClick={async () => {
                setExpediting(true)
                try {
                  const result = await expediteVfsUploads(vfsQueues)
                  if (result.failed > 0) {
                    Message.warning(
                      t('vfs_queue_expedite_partial', {
                        failed: result.failed,
                        total: result.total,
                      })
                    )
                  } else {
                    Message.success(t('vfs_queue_expedite_done'))
                  }
                } finally {
                  setExpediting(false)
                }
              }}
            >
              {t('vfs_queue_expedite')}
            </Button>}
            {vfsSummary.files > 0 && <Descriptions
              colon=" :"
              data={[
                {
                  label: t('vfs_queue_files'),
                  value: vfsSummary.files,
                },
                {
                  label: t('vfs_queue_pending_size'),
                  value: formatSize(vfsSummary.bytes),
                },
                {
                  label: t('vfs_uploading'),
                  value: vfsSummary.uploading,
                },
              ]}
            />}
            {vfsSummary.files > 0 && <List noDataElement={<NoData_module />}>
              {vfsQueues.flatMap(group =>
                group.items.map(item => (
                  <List.Item key={`${group.fs}-${item.id}`}>
                    <div style={{ width: '100%', display: 'flex' }}>
                      <div style={{ width: 'calc(100% - 12rem)', overflow: 'auto' }}>
                        <Typography.Ellipsis>{item.name}</Typography.Ellipsis>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {group.fs}
                        </Typography.Text>
                      </div>
                      <div style={{ width: '12rem' }}>
                        <Descriptions
                          size="small"
                          labelStyle={{ textAlign: 'right' }}
                          colon=" :"
                          data={[
                            {
                              label: t('size'),
                              value: formatSize(item.size),
                            },
                            {
                              label: t('vfs_queue_status'),
                              value: item.uploading ? t('vfs_uploading') : t('vfs_waiting'),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  </List.Item>
                ))
              )}
            </List>}
          </Space>
        </Card>
      )}
      {/* <Area data={rcloneStatsHistory} xField='elapsedTime' yField='speed' height={200} />  */}

      <Card style={{}} title={t('transferring')} bordered={false}>
        <List noDataElement={<NoData_module />}>
          {transmitList.map((item, index) => {
            return (
              <List.Item key={index}>
                <div style={{ width: '100%', display: 'flex' }}>
                  <div style={{ width: '5rem' }}>
                    <Progress
                      type={'circle'}
                      percent={item.percentage}
                      style={{ marginTop: '0.5rem' }}
                      size="small"
                    />
                  </div>
                  <div style={{ width: 'calc(100% - 5rem)', overflow: 'auto' }}>
                    <Typography.Ellipsis>{item.name}</Typography.Ellipsis>
                    <Descriptions
                      size="small"
                      labelStyle={{ textAlign: 'right' }}
                      colon=" :"
                      /* layout='inline-vertical' */
                      data={[
                        {
                          label: t('speed'),
                          value: `${formatSize(item.speed)}/s`,
                        },
                        {
                          label: t('size'),
                          value: `${formatSize(item.bytes)}/${formatSize(item.size)}`,
                        },
                        {
                          label: t('source'),
                          value: (item.srcFs || '').replace(openlistInfo.markInRclone + ':', ''),
                        },
                        {
                          label: t('speed_avg'),
                          value: `${formatSize(item.speedAvg)}/s`,
                        },
                        ...(Number(item.eta) > 0
                          ? [
                              {
                                label: t('eta'),
                                value: formatETA(item.eta!),
                              },
                            ]
                          : []),
                        ...(item.dstFs
                          ? [
                              {
                                label: t('target'),
                                value: (item.dstFs || '').replace(
                                  openlistInfo.markInRclone + ':',
                                  ''
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </div>
              </List.Item>
            )
          })}
        </List>
      </Card>
    </div>
  )
}

export { Transmit_page }
