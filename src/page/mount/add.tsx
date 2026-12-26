import {
  Alert,
  Button,
  Checkbox,
  Form,
  FormInstance,
  Input,
  Notification,
  Radio,
  Select,
  Space,
} from '@arco-design/web-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  formatPath,
  getURLSearchParam,
  getWinFspInstallState,
  showPathInExplorer,
} from '../../utils'
import {
  defaultMountConfig,
  defaultVfsConfig,
  vfsCacheModeParam,
  getDefaultMountConfig,
} from '../../controller/storage/mount/parameters/defaults'
import { rcloneInfo } from '../../services/rclone'
import {
  addMountStorage,
  editMountStorage,
  getAvailableDriveLetter,
  getMountStorage,
  mountStorage,
} from '../../controller/storage/mount/mount'
import { osInfo } from '../../services/ConfigService'
import { desktopDir, homeDir } from '@tauri-apps/api/path'
import { InputForm_module, paramsType2FormItems } from '../other/InputForm'
import { filterHideStorage } from '../../services/storage/StorageManager'
import { MountOptions, VfsOptions } from '../../type/rclone/storage/mount/parameters'
import { searchStorageInfo } from '../../controller/storage/allList'
import { ParametersType } from '../../type/defaults'
import { normalizeMountPath } from '../../repositories/mount/mountHelpers'

const FormItem = Form.Item

export default function AddMount_page() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [storageName, setStorageName] = useState<string>()
  const [showAllOptions, setShowAllOptions] = useState(false)
  const [mountPath, setMountPath] = useState<string>('')
  const [autoMount, setAutoMount] = useState(true)
  const [vfsOptFormHook, setVfsOptFormHook] = useState<FormInstance>() //表单实例
  const [mountOptFormHook, setMountOptFormHook] = useState<FormInstance>() //表单实例
  const [editLoadedVersion, setEditLoadedVersion] = useState(0)

  const RadioGroup = Radio.Group
  const storageList = filterHideStorage(rcloneInfo.storageList)
  const isEditMode = getURLSearchParam('edit') === 'true'
  const isWindows = rcloneInfo.version.os.toLowerCase().includes('windows')
  const isMacOS = rcloneInfo.version.os.toLowerCase().includes('darwin')

  // 根据平台获取默认挂载配置（macOS 自动设置 MountType=nfsmount）
  const [parameters, setParameters] = useState<{ vfsOpt: VfsOptions; mountOpt: MountOptions }>({
    mountOpt: getDefaultMountConfig(isMacOS),
    vfsOpt: defaultVfsConfig,
  })

  // 判断是否为预定义路径：自动盘符、桌面路径、挂载路径
  const isPredefinedPath = mountPath === '*' || mountPath.startsWith('~/Desktop/') || mountPath.startsWith('~/Mounts/')
  // 自定义路径：既不是自动盘符也不是桌面路径
  const isMountPathCustom = !isPredefinedPath
  // 是否为盘符路径（Windows）：自动盘符或盘符格式
  const mountPathuIsDriveLetter =
    isWindows && (mountPath === '*' || mountPath.endsWith(':') || mountPath.endsWith(':/'))
  const cacheMode = String(parameters.vfsOpt.CacheMode || 'writes').toLowerCase()

  const checkWinFspState = async () => {
    if (osInfo.osType === 'windows' && rcloneInfo.endpoint.isLocal) {
      const winFspInstallState = await getWinFspInstallState()
      if (!winFspInstallState) {
        navigate('/mount')
        Notification.warning({
          id: 'winfsp_not_installed',
          title: t('warning'),
          content: t('winfsp_not_installed'),
        })
      }
    }
  }

  const editMode = async () => {
    let mountPathTemp = getURLSearchParam('mountPath')
    // 规范化路径以便查找
    const normalizeMountPath = (path: string): string => {
      if (!path) return path
      let normalized = path.replace(/\\/g, '/')
      // 移除尾随斜杠（除了盘符后的冒号）
      if (normalized.length > 2 && normalized.endsWith('/') && !normalized.endsWith(':/')) {
        normalized = normalized.slice(0, -1)
      }
      return normalized
    }
    mountPathTemp = normalizeMountPath(mountPathTemp)
    const mount = getMountStorage(mountPathTemp)
    if (mount) {
      // 尝试将绝对路径转换回 ~/Desktop/ 或 ~/Mounts/ 形式（如果适用）
      let displayMountPath = mount.mountPath
      try {
        const homeDirStr = await homeDir()
        const desktopDirStr = await desktopDir()
        const normalizedHome = homeDirStr.replace(/\\/g, '/')
        const normalizedDesktop = desktopDirStr ? desktopDirStr.replace(/\\/g, '/') : normalizedHome + '/Desktop'
        const normalizedMount = displayMountPath.replace(/\\/g, '/')
        
        if (normalizedDesktop && normalizedMount.startsWith(normalizedDesktop + '/')) {
          displayMountPath = '~/Desktop/' + normalizedMount.substring((normalizedDesktop + '/').length)
        } else if (normalizedMount.startsWith(normalizedHome + '/Mounts/')) {
          displayMountPath = '~/Mounts/' + normalizedMount.substring((normalizedHome + '/Mounts/').length)
        }
      } catch (e) {
        // 忽略错误，使用原始路径
      }
      setStorageName(mount.storageName)
      setMountPath(displayMountPath)
      setAutoMount(mount.autoMount)
      setParameters(mount.parameters as { vfsOpt: VfsOptions; mountOpt: MountOptions })
      setEditLoadedVersion(v => v + 1)
    }
  }

  useEffect(() => {
    checkWinFspState()

    if (storageList.length === 0) {
      navigate('/mount')
      Notification.warning({
        id: 'no_storage',
        title: t('warning'),
        content: t('not_add_storage'),
      })
      return
    } else if (getURLSearchParam('name')) {
      setStorageName(getURLSearchParam('name'))
    } else if (!storageName) {
      setStorageName(storageList[0]?.name || '')
    }

    if (isEditMode) {
      editMode()
    }
  }, [])

  useEffect(() => {
    setMountPath(mountPath.replace(/\\/g, '/').replace(/\/+/g, '/'))
    //默认卷标
    if (mountPathuIsDriveLetter && parameters.mountOpt.VolumeName === '') {
      setParameters({
        ...parameters,
        mountOpt: { ...parameters.mountOpt, VolumeName: storageName ? storageName : '' },
      })
      mountOptFormHook && mountOptFormHook.setFieldsValue({ VolumeName: storageName })
    }
  }, [mountPath])

  useEffect(() => {
    if (!isEditMode) {
      //默认挂载路径
      if (isWindows) {
        //setMountPath('*')
        setMountPath('~/Desktop/' + storageName)
      } else {
        if (storageName) {
          if (isMacOS) {
            // macOS: 使用 ~/Mounts/ 而非 ~/Desktop/，避免桌面权限问题
            setMountPath('~/Mounts/' + storageName)
          } else {
            setMountPath('/mnt/' + storageName)
          }
        }
      }

      //默认卷标
      if (mountPathuIsDriveLetter) {
        mountOptFormHook && mountOptFormHook.setFieldsValue({ VolumeName: storageName })
      }

      // SMB/NFS 存储默认使用网络驱动器模式（显示正确的网络驱动器图标）
      if (storageName && isWindows && mountPathuIsDriveLetter) {
        const storage = storageList.find(s => s.name === storageName)
        if (storage && (storage.type.toLowerCase() === 'smb' || storage.type.toLowerCase() === 'nfs')) {
          setParameters(prev => ({
            ...prev,
            mountOpt: { ...prev.mountOpt, NetworkMode: true },
          }))
          mountOptFormHook?.setFieldValue('NetworkMode', true)
        }
      }
    }
  }, [storageName])

  useEffect(() => {
    if (isMacOS && !parameters.mountOpt.MountType) {
      setParameters(prev => ({
        ...prev,
        mountOpt: {
          ...prev.mountOpt,
          MountType: 'nfsmount',
        },
      }))
      mountOptFormHook?.setFieldsValue({ MountType: 'nfsmount' })
    }
  }, [isMacOS, mountOptFormHook, parameters.mountOpt.MountType])

  useEffect(() => {
    vfsOptFormHook && vfsOptFormHook.setFieldsValue(parameters.vfsOpt)
    mountOptFormHook && mountOptFormHook.setFieldsValue(parameters.mountOpt)
  }, [vfsOptFormHook, mountOptFormHook, editLoadedVersion])

  const applyCachePreset = (mode: 'off' | 'minimal' | 'writes' | 'full') => {
    const next = { ...parameters.vfsOpt, CacheMode: mode }
    if (mode === 'off' || mode === 'minimal') {
      next.CacheMaxSize = 1073741824 // 1GB
      next.WriteBack = 1000000000 // 1s
      next.ReadAhead = 4194304 // 4MB
      next.DirCacheTime = 30000000000 // 30s
    } else if (mode === 'writes') {
      next.CacheMaxSize = 10737418240 // 10GB
      next.WriteBack = 5000000000 // 5s
      next.ReadAhead = 33554432 // 32MB
      next.DirCacheTime = 120000000000 // 2min
    } else {
      next.CacheMaxSize = 21474836480 // 20GB
      next.WriteBack = 15000000000 // 15s
      next.ReadAhead = 134217728 // 128MB
      next.DirCacheTime = 300000000000 // 5min
    }
    setParameters({ ...parameters, vfsOpt: next })
    vfsOptFormHook?.setFieldsValue(next)
  }

  return (
    <div>
      <h2 style={{ fontSize: '1.5rem', marginBottom: '2rem', marginLeft: '1.8rem' }}>
        {!isEditMode ? t('add_mount') : t('edit_mount')}
      </h2>

      {/* 基础选项 - 始终显示 */}
      <div style={{ marginBottom: showAllOptions ? '1rem' : '0' }}>
        <FormItem label={t('storage')}>
          <Select
            /* bordered={false} */ value={storageName || ''}
            placeholder={t('please_select')}
            onChange={value => setStorageName(value)}
          >
            {storageList.map(item => {
              return (
                <Select.Option key={item.name} value={item.name}>
                  {item.name}({t(searchStorageInfo(item.type).label)})
                </Select.Option>
              )
            })}
          </Select>
        </FormItem>

        <FormItem label={t('mount_path')}>
          {isMountPathCustom && (
            <>
              <Input
                value={mountPath}
                onChange={value => setMountPath(value)}
                placeholder={t('please_input')}
              />
              <br />
              <br />
            </>
          )}
          <RadioGroup
            value={!isMountPathCustom ? mountPath : ''}
            onChange={value => setMountPath(value)}
          >
            <Radio value={`~/Desktop/${storageName}`}>
              {t('desktop')}({t('recommend')})
            </Radio>
            {isMacOS && (
              <Radio value={`~/Mounts/${storageName}`}>
                ~/Mounts/ ({t('recommend')})
              </Radio>
            )}
            {isWindows && <Radio value="*">{t('auto_drive_letter')}</Radio>}
            <Radio value="">{t('custom')}</Radio>
          </RadioGroup>
        </FormItem>

        <FormItem
          label={t('VolumeName') + '(' + t('optional') + ')'}
          hidden={!mountPathuIsDriveLetter || showAllOptions}
        >
          <Input
            /* bordered={false} */ value={parameters.mountOpt.VolumeName}
            placeholder={t('please_input')}
            onChange={value =>
              setParameters({
                ...parameters,
                mountOpt: { ...parameters.mountOpt, VolumeName: value },
              })
            }
          />
        </FormItem>

        {!showAllOptions && (
          <>
            <FormItem label={t('mount_options')}>
              <Space>
                <Checkbox
                  checked={parameters.vfsOpt.ReadOnly}
                  onChange={checked => {
                    vfsOptFormHook?.setFieldValue('ReadOnly', checked)
                  }}
                >
                  {t('read_only')}
                </Checkbox>
                {mountPathuIsDriveLetter && (
                  <Checkbox
                    checked={!parameters.mountOpt.NetworkMode}
                    onChange={checked => {
                      mountOptFormHook?.setFieldValue('NetworkMode', !checked)
                    }}
                  >
                    {t('simulate_hard_drive')}
                  </Checkbox>
                )}
              </Space>
            </FormItem>
            {isMacOS && (
              <FormItem label={t('mount_backend')}>
                <Select
                  value={parameters.mountOpt.MountType || 'nfsmount'}
                  onChange={value => {
                    setParameters({
                      ...parameters,
                      mountOpt: { ...parameters.mountOpt, MountType: value },
                    })
                    mountOptFormHook?.setFieldValue('MountType', value)
                  }}
                >
                  <Select.Option value="nfsmount">nfsmount ({t('recommend')})</Select.Option>
                  <Select.Option value="fuse-t">fuse-t</Select.Option>
                  <Select.Option value="macfuse">macfuse</Select.Option>
                </Select>
                {/* FUSE-T 安全提示 */}
                {parameters.mountOpt.MountType === 'fuse-t' && (
                  <Alert
                    type="warning"
                    content={t('mac_fuse_t_security_tip')}
                    style={{ marginTop: '0.5rem' }}
                  />
                )}
              </FormItem>
            )}
            <FormItem label={t('cache_strategy')}>
              <Space wrap>
                <Button
                  type={cacheMode === 'writes' ? 'primary' : 'secondary'}
                  onClick={() => applyCachePreset('writes')}
                >
                  {t('preset_balanced')}
                </Button>
                <Button
                  type={cacheMode === 'full' ? 'primary' : 'secondary'}
                  onClick={() => applyCachePreset('full')}
                >
                  {t('preset_performance')}
                </Button>
                <Button
                  type={cacheMode === 'minimal' ? 'primary' : 'secondary'}
                  onClick={() => applyCachePreset('minimal')}
                >
                  {t('preset_low_disk')}
                </Button>
                <Button
                  type={cacheMode === 'off' ? 'primary' : 'secondary'}
                  onClick={() => applyCachePreset('off')}
                >
                  {t('preset_compatibility')}
                </Button>
              </Space>
              <Alert
                style={{ marginTop: '0.5rem' }}
                type={cacheMode === 'full' ? 'warning' : 'info'}
                content={
                  cacheMode === 'full'
                    ? t('cache_mode_tip_full')
                    : cacheMode === 'off'
                      ? t('cache_mode_tip_off')
                      : cacheMode === 'minimal'
                        ? t('cache_mode_tip_minimal')
                        : t('cache_mode_tip_writes')
                }
              />
            </FormItem>
          </>
        )}
        {showAllOptions && isMacOS && (
          <FormItem label={t('mount_backend')}>
            <Select
              value={parameters.mountOpt.MountType || 'nfsmount'}
              onChange={value => {
                setParameters({
                  ...parameters,
                  mountOpt: { ...parameters.mountOpt, MountType: value },
                })
                mountOptFormHook?.setFieldValue('MountType', value)
              }}
            >
              <Select.Option value="nfsmount">nfsmount ({t('recommend')})</Select.Option>
              <Select.Option value="fuse-t">fuse-t</Select.Option>
              <Select.Option value="macfuse">macfuse</Select.Option>
            </Select>
            {/* FUSE-T 安全提示 */}
            {parameters.mountOpt.MountType === 'fuse-t' && (
              <Alert
                type="warning"
                content={t('mac_fuse_t_security_tip')}
                style={{ marginTop: '0.5rem' }}
              />
            )}
          </FormItem>
        )}
      </div>

      {/* 高级选项 - 仅在展开时显示 */}
      {
        <div style={{ display: showAllOptions ? 'block' : 'none' }}>
          <InputForm_module
            data={paramsType2FormItems(defaultMountConfig, undefined, ['MountType']).map(item => {
              const durationFields = ['AttrTimeout']
              const sizeSuffixFields = ['MaxReadAhead']
              if (durationFields.includes(item.name)) {
                return { ...item, exType: 'Duration' as const }
              }
              if (sizeSuffixFields.includes(item.name)) {
                return { ...item, exType: 'SizeSuffix' as const }
              }
              return item
            })}
            onChange={data => {
              setParameters(prev => ({ ...prev, mountOpt: { ...prev.mountOpt, ...data } }))
            }}
            overwriteValues={parameters.mountOpt satisfies ParametersType}
            setFormHook={form => {
              setMountOptFormHook(form)
            }}
          />
          <InputForm_module
            data={[
              vfsCacheModeParam,
              ...paramsType2FormItems(defaultVfsConfig, undefined, ['CacheMode']).map(item => {
                // 标记字节大小和时间持续字段，使用人性化输入组件
                const sizeSuffixFields = ['CacheMaxSize', 'ReadAhead', 'ChunkSize', 'ChunkSizeLimit', 'DiskSpaceTotalSize']
                const durationFields = ['CacheMaxAge', 'CachePollInterval', 'DirCacheTime', 'PollInterval', 'ReadWait', 'WriteBack', 'WriteWait']
                if (sizeSuffixFields.includes(item.name)) {
                  return { ...item, exType: 'SizeSuffix' as const }
                }
                if (durationFields.includes(item.name)) {
                  return { ...item, exType: 'Duration' as const }
                }
                return item
              }),
            ]}
            onChange={data => {
              setParameters(prev => ({ ...prev, vfsOpt: { ...prev.vfsOpt, ...data } }))
            }}
            overwriteValues={parameters.vfsOpt satisfies ParametersType}
            setFormHook={form => {
              setVfsOptFormHook(form)
            }}
          />
        </div>
      }

      {/* 按钮 */}
      <div style={{ width: '100%', textAlign: 'right', marginTop: '1rem' }}>
        <Space>
          <Checkbox
            checked={autoMount}
            onChange={checked => {
              setAutoMount(checked)
            }}
          >
            {t('auto_mount')}
          </Checkbox>
          {!showAllOptions && (
            <Button
              onClick={() => {
                setShowAllOptions(!showAllOptions)
              }}
              type="text"
            >
              {t('show_all_options')}
            </Button>
          )}
          <Button
            onClick={() => {
              navigate('/mount')
            }}
          >
            {t('step_back')}
          </Button>
          <Button
            disabled={!storageName || !mountPath}
            onClick={async () => {
              // 编辑模式下获取原始路径
              const originalMountPath = isEditMode ? getURLSearchParam('mountPath') : ''

              let mountPathTemp = mountPath
              if (mountPath === '*') {
                mountPathTemp = await getAvailableDriveLetter()
                // 检查是否成功获取到可用盘符
                if (!mountPathTemp) {
                  Notification.error({
                    title: t('error'),
                    content: t('no_available_drive_letter') || 'No available drive letter',
                  })
                  return
                }
              } else if (/* !isWindows &&  */ mountPath.startsWith('~/')) {
                if (mountPath.startsWith('~/Desktop/')) {
                  // 使用系统 API 获取真实桌面路径（兼容 OneDrive 等重定向）
                  const desktopDirStr = await desktopDir()
                  if (desktopDirStr) {
                    let normalizedDesktop = desktopDirStr.replace(/\\/g, '/')
                    if (!normalizedDesktop.endsWith('/')) {
                      normalizedDesktop = normalizedDesktop + '/'
                    }
                    // ~/Desktop/ -> actual desktop path
                    mountPathTemp = normalizedDesktop + mountPath.substring('~/Desktop/'.length)
                  } else {
                    // fallback: 使用 homeDir
                    let homeDirStr = await homeDir()
                    if (!homeDirStr.endsWith('/')) {
                      homeDirStr = homeDirStr + '/'
                    }
                    mountPathTemp = mountPath.replace('~/', homeDirStr)
                  }
                } else {
                  let homeDirStr = await homeDir()
                  if (!homeDirStr.endsWith('/')) {
                    homeDirStr = homeDirStr + '/'
                  }
                  mountPathTemp = mountPath.replace('~/', homeDirStr)
                }
              }

              mountPathTemp = formatPath(mountPathTemp, isWindows)

              const isDuplicate = isEditMode
                ? normalizeMountPath(mountPathTemp) !== normalizeMountPath(originalMountPath) &&
                  Boolean(getMountStorage(mountPathTemp))
                : Boolean(getMountStorage(mountPathTemp))
              if (isDuplicate) {
                Notification.error({
                  title: t('error'),
                  content: t('mount_path_already_exists'),
                })
                return
              }

              if (isEditMode) {
                await editMountStorage(
                  {
                    storageName: storageName!,
                    mountPath: mountPathTemp,
                    parameters: parameters,
                    autoMount: autoMount,
                  },
                  originalMountPath
                )
              } else {
                await addMountStorage(storageName!, mountPathTemp, parameters, autoMount)
              }

              if (isEditMode) {
                Notification.success({
                  title: t('success'),
                  content: t('save_successfully'),
                })
              } else {
                const success = await mountStorage(getMountStorage(mountPathTemp)!)
                if (success) {
                  Notification.success({
                    title: t('success'),
                    content: t('mount_storage_successfully'),
                  })
                  if (isWindows && rcloneInfo.endpoint.isLocal) {
                    showPathInExplorer(mountPathTemp, true)
                  }
                }
              }
              navigate('/mount')
            }}
            type="primary"
          >
            {isEditMode ? t('save') : t('mount')}
          </Button>
        </Space>
      </div>
    </div>
  )
}
