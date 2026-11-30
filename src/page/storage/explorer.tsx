import { CSSProperties, useEffect, useState } from 'react'
import {
  Badge,
  Button,
  Dropdown,
  Grid,
  Input,
  Link,
  Menu,
  Message,
  Modal,
  Notification,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  TableColumnProps,
  Typography,
  Upload,
} from '@arco-design/web-react'
import {
  IconCopy,
  IconDelete,
  IconEdit,
  IconFolderAdd,
  IconLeft,
  IconMore,
  IconPaste,
  IconRefresh,
  IconScissor,
  IconUpload,
} from '@arco-design/web-react/icon'
import { rcloneInfo } from '../../services/rclone'
import { logger } from '../../services'
import { useTranslation } from 'react-i18next'
import { filterHideStorage } from '../../services/storage/StorageManager'
import { delDir, delFile, getFileList, mkDir, uploadFileRequest } from '../../services/storage/FileManager'
import { copyDir, copyFile, moveDir, moveFile } from '../../services/storage/TransferService'
import { FileInfo } from '../../type/rclone/rcloneInfo'
import { formatSize, getURLSearchParam } from '../../utils'
import { getParentPath } from '../../services'
import { RequestOptions } from '@arco-design/web-react/es/Upload'
import { NoData_module } from '../other/noData'
import { clipListItem } from '../../type/page/storage/explorer'
const Row = Grid.Row
const Col = Grid.Col

const tipsStyle: CSSProperties = {
  textAlign: 'center',
  paddingTop: '6rem',
  fontSize: '1rem',
}

function ExplorerItem() {
  const { t } = useTranslation()

  const [modal, contextHolder] = Modal.useModal()
  const [storageName, setStorageName] = useState<string>()
  const [path, setPath] = useState<string>()
  const [pathTemp, setPathTemp] = useState<string>('')

  const [fileList, setFileInfo] = useState<Array<FileInfo>>()

  const [loading, setLoading] = useState<boolean>()

  const [clipList, setClipList] = useState<Array<clipListItem>>([])

  const columns: TableColumnProps[] = [
    {
      title: t('name'),
      dataIndex: 'fileName',
      ellipsis: true,
    },
    {
      title: t('modified_time'),
      dataIndex: 'fileModTime',
      ellipsis: true,
      width: '10.5rem',
    },
    {
      title: t('size'),
      dataIndex: 'fileSize',
      ellipsis: true,
      width: '7rem',
    },
    {
      title: t('actions'),
      dataIndex: 'actions',
      align: 'right',
      width: '10rem',
    },
  ]

  //刷新文件列表
  async function fileInfo(forceRefresh?: boolean) {
    setLoading(true)
    try {
      const l = await getFileList(storageName!, path!, forceRefresh)
      setFileInfo(l)
    } finally {
      setLoading(false)
    }
  }

  // 路径处理函数：规范化路径格式
  const sanitizePath = (inputPath: string): string => {
    if (!inputPath) return '/'
    let sanitized = inputPath.replace(/\\/g, '/')
    if (!sanitized.startsWith('/')) {
      sanitized = '/' + sanitized
    }
    return sanitized
  }

  // 创建一个自定义函数用于更新路径，确保路径始终符合规范
  const updatePath = (newPath: string) => {
    const sanitizedPath = sanitizePath(newPath)
    setPath(sanitizedPath)
    setPathTemp(sanitizedPath)
  }

  //剪贴板去重
  const isClipHave = (storageName_: string, path: string): boolean => {
    return clipList.findIndex(v => v.storageName === storageName_ && v.path === path) !== -1
  }
  const addCilp = (clip: clipListItem) => {
    if (isClipHave(clip.storageName, clip.path)) return
    setClipList([
      ...clipList,
      { isMove: clip.isMove, storageName: clip.storageName, path: clip.path, isDir: clip.isDir },
    ])
  }

  useEffect(() => {
    //页面加载时，从URL中获取存储名称和路径
    if (getURLSearchParam('name')) {
      setStorageName(getURLSearchParam('name'))
      /*             if (getURLSearchParam('path')) {
                            setPath(getURLSearchParam('path'))
                        } */
    }

    if (!storageName && !getURLSearchParam('name') && rcloneInfo.storageList.length > 0) {
      for (const item of rcloneInfo.storageList) {
        if (item.hide) continue
        setStorageName(item.name)
        break
      }
    }
  }, [])

  useEffect(() => {
    if (storageName && path) {
      fileInfo()
    }
  }, [path])

  useEffect(() => {
    if (storageName && !path) {
      updatePath('/')
      setPathTemp('/')
    }

    if (storageName && path) {
      fileInfo()
    }
  }, [storageName])

  useEffect(() => {}, [clipList])

  function MakeDir() {
    let dirNameTemp = ''
    if (storageName && path) {
      modal.info!({
        title: t('create_directory'),
        icon: null,
        content: (
          <Input
            placeholder={t('please_input')}
            defaultValue={dirNameTemp}
            onChange={value => (dirNameTemp = value)}
          />
        ),
        onOk: async () => {
          dirNameTemp
            ? await mkDir(storageName, path + '/' + dirNameTemp, fileInfo)
            : Message.error(t('dir_name_cannot_empty'))
        },
      })
    }
  }

  function UploadFile() {
    if (storageName && path) {
      modal.info!({
        title: t('upload_file'),
        icon: null,
        content: (
          <>
            <Upload
              drag
              customRequest={(option: RequestOptions) => {
                uploadFileRequest(option, storageName, path)
              }}
            ></Upload>
          </>
        ),
        onOk: () => fileInfo(),
        onCancel: () => fileInfo(),
      })
    }
  }

  function fileRename(filePath: string, isDir: boolean) {
    const parentPath = getParentPath(filePath)
    logger.debug('File rename - parent path', 'Explorer', { filePath, parentPath })

    let nameTemp = filePath.split('/').pop()!
    modal.info!({
      title: t('rename'),
      icon: null,
      content: (
        <Input
          placeholder={t('please_input')}
          defaultValue={nameTemp}
          onChange={value => (nameTemp = value)}
        />
      ),
      onOk: async () => {
        if (nameTemp) {
          try {
            isDir
              ? await moveDir(storageName!, filePath, storageName!, getParentPath(filePath), nameTemp)
              : await moveFile(
                  storageName!,
                  filePath,
                  storageName!,
                  getParentPath(filePath),
                  nameTemp
                )
            fileInfo()
          } catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error)
            // S3等对象存储不支持原生重命名
            if (errorMsg.includes('not supported') || errorMsg.includes('rename')) {
              Message.error(t('rename_not_supported'))
            } else if (isDir && (errorMsg.includes('DirMove') || errorMsg.includes('500') || errorMsg.includes('Internal Server Error'))) {
              // S3目录重命名失败的特殊处理
              Message.error(t('s3_rename_dir_not_supported'))
            } else {
              Message.error(t('rename_failed') + ': ' + errorMsg)
            }
          }
        } else {
          Message.error(t('name_cannot_empty'))
        }
      },
    })
  }

  const openFile = (path: string) => {
    logger.debug('Open file', 'Explorer', { path })
    Message.info({ content: t('mount_the_storage_to_download_files'), id: 'openfile' })
  }

  return (
    <div style={{ height: '100%', width: '100%' }}>
      <div style={{ width: '100%', height: '2rem' }}>
        {contextHolder}
        <Row>
          <Col flex="2rem">
            <Button
              /* type='secondary' */ icon={<IconLeft />}
              onClick={() => {
                updatePath(getParentPath(path!))
              }}
              disabled={!storageName}
              type="text"
              title={t('parent_directory')}
            />
          </Col>
          <Col flex="2rem">
            <Button
              /* type='secondary'  */ icon={<IconRefresh />}
              onClick={() => fileInfo(true)}
              disabled={!storageName}
              type="text"
              title={t('refresh')}
            />
          </Col>
          <Col style={{ paddingLeft: '1rem', paddingRight: '0.2rem' }} flex="10rem">
            <Select
              /* bordered={false} */ value={storageName || ''}
              placeholder={t('please_select')}
              onChange={value => {
                if (value !== storageName) {
                  setStorageName(value)
                  setPathTemp('/')
                  setPath('/')
                }
              }}
            >
              {filterHideStorage(rcloneInfo.storageList).map(item => (
                <Select.Option key={item.name} value={item.name}>
                  {item.name}
                  {/* ({searchStorageInfo(item.type).label}) */}
                </Select.Option>
              ))}
            </Select>
          </Col>
          <Col style={{ paddingLeft: '0.2rem', paddingRight: '1rem' }} flex="auto">
            <Input
              disabled={!storageName}
              value={pathTemp}
              normalize={() => {
                return path!
              }}
              onChange={value => {
                setPathTemp(value)
              }}
              onPressEnter={() => {
                updatePath(pathTemp)
              }}
            />
          </Col>

          <Col flex="2rem">
            <Button
              icon={<IconFolderAdd />}
              onClick={MakeDir}
              disabled={!storageName && !path}
              type="text"
              title={t('create_directory')}
            />
          </Col>
          <Col flex="2rem">
            <Button
              icon={<IconUpload />}
              onClick={UploadFile}
              disabled={!storageName && !path}
              type="text"
              title={t('upload_file')}
            />
          </Col>
          <Col flex="2rem">
            <Badge count={clipList.length} maxCount={9} title={t('clip_board')}>
              <Dropdown
                disabled={clipList.length == 0}
                droplist={
                  <Menu>
                    <Menu.Item
                      onClick={async () => {
                        const failed: typeof clipList = []
                        const errors: string[] = []
                        for (const item of clipList) {
                          const transfer = item.isMove
                            ? (item.isDir ? moveDir : moveFile)
                            : (item.isDir ? copyDir : copyFile)
                          try {
                            await transfer(item.storageName, item.path, storageName!, path!)
                          } catch (error) {
                            failed.push(item)
                            errors.push(error instanceof Error ? error.message : String(error))
                          }
                        }
                        setClipList(failed)
                        fileInfo()
                        if (errors.length) {
                          Notification.error({ title: t('error'), content: errors.join('\n') })
                        } else {
                          Notification.success({
                            title: t('success'),
                            content: t('transm_task_created'),
                          })
                        }
                      }}
                      key="p"
                      disabled={!storageName && !path}
                    >
                      {t('paste')}({clipList.length})
                    </Menu.Item>
                    <Menu.Item onClick={() => setClipList([])} key="q">
                      {t('empty_the_clipboard')}
                    </Menu.Item>
                  </Menu>
                }
                position="bl"
              >
                <Button icon={<IconPaste />} type="text" />
              </Dropdown>
            </Badge>
          </Col>
        </Row>
      </div>

      <div style={{ height: 'calc(100% - 2rem)', marginTop: '1rem', overflow: 'auto' }}>
        {storageName ? (
          <>
            {fileList ? (
              <Table
                columns={columns}
                loading={loading || false}
                pagination={false}
                rowKey="path"
                size="small"
                noDataElement={<NoData_module />}
                data={fileList.map(item => {
                  return {
                    ...item,
                    fileName: (
                      <div style={{ width: '100%' }}>
                        <Link
                          style={{ width: '100%' }}
                          onClick={() => {
                            item.isDir ? updatePath(item.path) : openFile(item.path)
                          }}
                        >
                          <Typography.Ellipsis showTooltip>{item.name}</Typography.Ellipsis>
                        </Link>
                      </div>
                    ),
                    fileSize: item.size != -1 ? formatSize(item.size) : t('dir'),
                    fileModTime: new Date(item.modTime).toLocaleString(),
                    actions: (
                      <Space size={'mini'}>
                        <Button
                          onClick={() => {
                            addCilp({
                              isMove: false,
                              storageName: storageName!,
                              path: item.path,
                              isDir: item.isDir,
                            })
                          }}
                          type="text"
                          icon={<IconCopy />}
                          title={t('copy')}
                        />
                        <Button
                          onClick={() => {
                            addCilp({
                              isMove: true,
                              storageName: storageName!,
                              path: item.path,
                              isDir: item.isDir,
                            })
                          }}
                          type="text"
                          icon={<IconScissor />}
                          title={t('cut')}
                        />
                        <Dropdown
                          unmountOnExit={false}
                          droplist={
                            <Menu>
                              <Menu.Item
                                key="rename"
                                style={{ color: 'var(primary-4)' }}
                                onClick={() => fileRename(item.path, item.isDir)}
                              >
                                <IconEdit /> {t('rename')}
                              </Menu.Item>
                              <Menu.Item key="del" /* style={{ color: 'var(danger-4)' }} */>
                                <Popconfirm
                                  focusLock
                                  title={t('confirm_delete_question')}
                                  onOk={() => {
                                    item.isDir
                                      ? delDir(storageName!, item.path, fileInfo)
                                      : delFile(storageName!, item.path, fileInfo)
                                  }}
                                >
                                  <IconDelete /> {t('delete')}
                                </Popconfirm>
                              </Menu.Item>
                            </Menu>
                          }
                          position="bl"
                        >
                          <Button icon={<IconMore />} type="text" title={t('more')} />
                        </Dropdown>
                      </Space>
                    ),
                  }
                })}
              />
            ) : (
              <div style={{ textAlign: 'center', marginTop: '10rem', width: '100%', color: 'var(--color-text-1)' }}>
                <div>
                  {loading ? <Spin tip={t('filelist_loading')} /> : t('filelist_load_fail')}
                </div>
              </div>
            )}
          </>
        ) : (
          !storageName && <div style={tipsStyle}>{t('please_select_storage')}</div>
        )}
      </div>
    </div>
  )
}

export { ExplorerItem as Explorer_page }
