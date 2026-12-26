import {
  Button,
  Checkbox,
  Form,
  Grid,
  Input,
  InputNumber,
  Notification,
  Select,
  Space,
  Tooltip,
} from '@arco-design/web-react'
import { useReducer, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { nmConfig, roConfig } from '../../services/ConfigService'
import { TaskListItem } from '../../type/config'
import { rcloneInfo } from '../../services/rclone'
import { IconQuestionCircle } from '@arco-design/web-react/icon'
import { filterHideStorage } from '../../services/storage/StorageManager'
import { useNavigate } from 'react-router-dom'
import { saveTask } from '../../controller/task/task'
import { formatPath, getURLSearchParam } from '../../utils'
const Row = Grid.Row
const Col = Grid.Col

// 定义状态和 action 类型
type TaskInfoState = TaskListItem

type Action =
  | { type: 'setName'; payload: string }
  | { type: 'setRunTypeMode'; payload: string }
  | { type: 'setTaskType'; payload: string }
  | { type: 'setSourceStorageName'; payload: string }
  | { type: 'setSourcePath'; payload: string }
  | { type: 'setTargetStorageName'; payload: string }
  | { type: 'setTargetPath'; payload: string }
  | { type: 'setIntervalDays'; payload: number }
  | { type: 'setRunTime'; payload: { h: number; m: number; s: number } }
  | { type: 'setResync'; payload: boolean }
  | { type: 'setWhole'; payload: TaskListItem }

// 定义 reducer 函数
const reducer = (state: TaskInfoState, action: Action): TaskInfoState => {
  switch (action.type) {
    case 'setName':
      return { ...state, name: action.payload }
    case 'setRunTypeMode':
      return { ...state, run: { ...state.run, mode: action.payload } }
    case 'setTaskType':
      return { ...state, taskType: action.payload }
    case 'setSourceStorageName':
      return { ...state, source: { ...state.source, storageName: action.payload } }
    case 'setSourcePath':
      return { ...state, source: { ...state.source, path: formatPath(action.payload) } }
    case 'setTargetStorageName':
      return { ...state, target: { ...state.target, storageName: action.payload } }
    case 'setTargetPath':
      return { ...state, target: { ...state.target, path: formatPath(action.payload) } }
    case 'setIntervalDays':
      return {
        ...state,
        run: { ...state.run, time: { ...state.run.time, intervalDays: action.payload } },
      }
    case 'setRunTime':
      return { ...state, run: { ...state.run, time: { ...state.run.time, ...action.payload } } }
    case 'setResync':
      return { ...state, parameters: { ...state.parameters, resync: action.payload } }
    case 'setWhole':
      return action.payload
    default:
      throw new Error('Invalid action')
  }
}

type MultiplierOption = { name: string; value: number }
type TimeMultiplierState = MultiplierOption & { multiplicand: number }

function decomposeMultiplier(
  total: number | undefined,
  options: ReadonlyArray<MultiplierOption>,
  defaultIndex: number
): TimeMultiplierState {
  if (typeof total === 'number' && Number.isFinite(total) && total > 0) {
    const sorted = [...options].sort((a, b) => b.value - a.value)
    const match = sorted.find(option => option.value > 0 && total % option.value === 0)
    if (match) {
      return { name: match.name, value: match.value, multiplicand: total / match.value }
    }
  }
  const fallback = options[defaultIndex] ?? { name: 'day', value: 1 }
  return { name: fallback.name, value: fallback.value, multiplicand: 1 }
}

function getDefaultMultiplier(mode: string): TimeMultiplierState {
  if (mode === 'time') {
    const multiplier =
      roConfig.options.task.dateMultiplier.select[roConfig.options.task.dateMultiplier.defIndex]
    return {
      name: multiplier?.name || 'day',
      value: multiplier?.value || 1,
      multiplicand: 1,
    }
  }
  const multiplier =
    roConfig.options.task.intervalMultiplier.select[
      roConfig.options.task.intervalMultiplier.defIndex
    ]
  return {
    name: multiplier?.name || 'hour',
    value: multiplier?.value || 3600,
    multiplicand: 1,
  }
}

function AddTask_page() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const storageList = filterHideStorage(rcloneInfo.storageList)
  const defaultRunMode =
    roConfig.options.task.runMode.select[roConfig.options.task.runMode.defIndex] || 'interval'
  const [taskInfo, dispatch] = useReducer(reducer, {
    name: 'task_' + (nmConfig.task ? nmConfig.task.length + 1 : 1),
    taskType:
      roConfig.options.task.taskType.select[roConfig.options.task.taskType.defIndex] || 'copy',
    source: {
      storageName: storageList && storageList.length > 0 ? storageList[0]?.name || '' : '',
      path: '/',
    },
    target: {
      storageName:
        storageList && storageList.length > 0
          ? storageList.length > 1
            ? storageList[1]?.name || ''
            : storageList[0]?.name || ''
          : '',
      path: '/',
    },
    run: {
      mode: defaultRunMode,
      time: {
        intervalDays: 1,
        h: 10,
        m: 30,
        s: 0,
      },
    },
    runInfo: {},
    enable: true,
  })

  const [timeMultiplier, setTimeMultiplier] = useState<TimeMultiplierState>(() =>
    getDefaultMultiplier(defaultRunMode)
  )
  const [filterRulesText, setFilterRulesText] = useState('')

  const isEditMode = getURLSearchParam('edit') === 'true'

  const editMode = () => {
    const name = getURLSearchParam('taskName')
    const task = nmConfig.task.find(item => item.name === name)
    if (task) {
      dispatch({
        type: 'setWhole',
        payload: {
          ...task,
          run: {
            ...task.run,
            time: { ...task.run.time },
          },
          parameters: task.parameters ? { ...task.parameters } : undefined,
        },
      } as Action)
      setFilterRulesText(((task.parameters?.filterRules as string[]) || []).join('\n'))
      if (task.run.mode === 'time') {
        setTimeMultiplier(
          decomposeMultiplier(
            task.run.time.intervalDays,
            roConfig.options.task.dateMultiplier.select,
            roConfig.options.task.dateMultiplier.defIndex
          )
        )
      } else if (task.run.mode === 'interval') {
        setTimeMultiplier(
          decomposeMultiplier(
            task.run.interval,
            roConfig.options.task.intervalMultiplier.select,
            roConfig.options.task.intervalMultiplier.defIndex
          )
        )
      }
    }
  }

  useEffect(() => {
    if (isEditMode) {
      editMode()
    }
  }, [])

  return (
    <div style={{ width: '100%', height: '100%' }}>
      <h2 style={{ fontSize: '1.5rem', marginBottom: '2rem', marginLeft: '1.8rem' }}>
        {!isEditMode ? t('add_task') : t('edit_task')}
      </h2>
      <Form style={{ paddingRight: '10%' }}>
        <Form.Item label={t('task_name')} hidden={isEditMode}>
          <Input
            value={taskInfo.name}
            onChange={value => dispatch({ type: 'setName', payload: value } as Action)}
            placeholder={t('please_input')}
          />
        </Form.Item>
        <Form.Item label={t('task_run_mode')}>
          <Select
            onChange={value => {
              dispatch({ type: 'setRunTypeMode', payload: value } as Action)
              setTimeMultiplier(getDefaultMultiplier(value))
            }}
            value={taskInfo.run.mode}
          >
            {roConfig.options.task.runMode.select.map(item => (
              <Select.Option key={item} value={item}>
                {t(`task_run_mode_${item}_opt`)}
              </Select.Option>
            ))}
          </Select>
        </Form.Item>
        {taskInfo.run.mode != 'start' && taskInfo.run.mode !== 'disposable' && (
          <>
            <Form.Item label={t('interval')}>
              <Row>
                <Col flex={'6rem'}>
                  <Select
                    value={timeMultiplier.value || 1}
                    onChange={value => {
                      const found = (
                        taskInfo.run.mode === 'time'
                          ? roConfig.options.task.dateMultiplier.select
                          : roConfig.options.task.intervalMultiplier.select
                      ).find(item => item.value === value)
                      if (found) {
                        setTimeMultiplier({ ...found, multiplicand: timeMultiplier.multiplicand })
                      }
                    }}
                  >
                    {(taskInfo.run.mode === 'time'
                      ? roConfig.options.task.dateMultiplier.select
                      : roConfig.options.task.intervalMultiplier.select
                    ).map(item => (
                      <Select.Option key={item.value} value={item.value}>
                        {t(item.name)}(*{item.value})
                      </Select.Option>
                    ))}
                  </Select>
                </Col>
                <Col flex={'auto'}>
                  <InputNumber
                    mode="button"
                    min={1}
                    max={10000}
                    value={timeMultiplier.multiplicand}
                    precision={0}
                    onChange={value => {
                      setTimeMultiplier({ ...timeMultiplier, multiplicand: value })
                    }}
                  />
                </Col>
              </Row>
            </Form.Item>

            {taskInfo.run.mode === 'time' && (
              <>
                <Form.Item label={t('time')}>
                  <Row gutter={10}>
                    <Col flex={'1'}>
                      <InputNumber
                        min={0}
                        max={23}
                        precision={0}
                        value={taskInfo.run.time.h}
                        suffix={t('hour')}
                        onChange={value =>
                          dispatch({
                            type: 'setRunTime',
                            payload: { ...taskInfo.run.time, h: value },
                          } as Action)
                        }
                      />
                    </Col>
                    <Col flex={'1'}>
                      <InputNumber
                        min={0}
                        max={59}
                        precision={0}
                        value={taskInfo.run.time.m}
                        suffix={t('minute')}
                        onChange={value =>
                          dispatch({
                            type: 'setRunTime',
                            payload: { ...taskInfo.run.time, m: value },
                          } as Action)
                        }
                      />
                    </Col>
                    <Col flex={'1'}>
                      <InputNumber
                        min={0}
                        max={59}
                        precision={0}
                        value={taskInfo.run.time.s}
                        suffix={t('second')}
                        onChange={value =>
                          dispatch({
                            type: 'setRunTime',
                            payload: { ...taskInfo.run.time, s: value },
                          } as Action)
                        }
                      />
                    </Col>
                  </Row>
                </Form.Item>
              </>
            )}
          </>
        )}

        <Form.Item label={t('task_type')}>
          <Select
            onChange={value => dispatch({ type: 'setTaskType', payload: value } as Action)}
            value={taskInfo.taskType}
          >
            {roConfig.options.task.taskType.select.map(item => (
              <Select.Option key={item} value={item}>
                {t(`${item}`)}
              </Select.Option>
            ))}
          </Select>
        </Form.Item>

        {taskInfo.taskType === 'bisync' && (
          <Form.Item label={t('resync')}>
            <Checkbox
              checked={taskInfo.parameters?.resync === true}
              onChange={checked =>
                dispatch({ type: 'setResync', payload: checked } as Action)
              }
            >
              {t('force_resync')}
            </Checkbox>
            <div style={{ fontSize: '12px', color: '#999', marginTop: '4px' }}>
              {t('force_resync_tip')}
            </div>
          </Form.Item>
        )}

        <Form.Item label={t('source_path')}>
          <Row>
            <Col flex={'7rem'}>
              <Select
                value={taskInfo.source.storageName}
                placeholder={t('please_select')}
                onChange={value =>
                  dispatch({ type: 'setSourceStorageName', payload: value } as Action)
                }
              >
                {storageList.map(item => (
                  <Select.Option key={item.name} value={item.name}>
                    {item.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            <Col flex={'auto'}>
              <Input
                value={taskInfo.source.path}
                onChange={value => dispatch({ type: 'setSourcePath', payload: value } as Action)}
                disabled={!taskInfo.source.storageName}
              />
            </Col>
            <Col flex={'2rem'}>
              <Tooltip content={t('explain_for_task_path_format')}>
                <Button icon={<IconQuestionCircle />} />
              </Tooltip>
            </Col>
          </Row>
        </Form.Item>

        {taskInfo.taskType !== 'delete' && (
          <Form.Item label={t('target_path')}>
            <Row>
              <Col flex={'7rem'}>
                <Select
                  value={taskInfo.target.storageName}
                  placeholder={t('please_select')}
                  onChange={value =>
                    dispatch({ type: 'setTargetStorageName', payload: value } as Action)
                  }
                >
                  {storageList.map(item => (
                    <Select.Option key={item.name} value={item.name}>
                      {item.name}
                    </Select.Option>
                  ))}
                </Select>
              </Col>
              <Col flex={'auto'}>
                <Input
                  value={taskInfo.target.path}
                  onChange={value => dispatch({ type: 'setTargetPath', payload: value } as Action)}
                  disabled={!taskInfo.target.storageName}
                />
              </Col>
              <Col flex={'2rem'}>
                <Tooltip content={t('explain_for_task_path_format')}>
                  <Button icon={<IconQuestionCircle />} />
                </Tooltip>
              </Col>
            </Row>
          </Form.Item>
        )}

        {taskInfo.taskType !== 'delete' && (
          <Form.Item label={t('filter_rules')}>
            <Input.TextArea
              value={filterRulesText}
              onChange={value => setFilterRulesText(value)}
              placeholder={t('filter_rules_placeholder')}
              autoSize={{ minRows: 2, maxRows: 6 }}
            />
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-3)', marginTop: '0.25rem' }}>
              {t('filter_rules_help')}
            </div>
          </Form.Item>
        )}
      </Form>
      <div style={{ marginTop: '20px', textAlign: 'right' }}>
        <Space>
          <Button
            onClick={() => {
              navigate('/task/')
            }}
          >
            {t('step_back')}
          </Button>
          <Button
            type="primary"
            onClick={async () => {
              const parsedFilterRules = filterRulesText
                .split('\n')
                .map(line => line.trim())
                .filter(line => line !== '')
              const nextParameters = {
                ...taskInfo.parameters,
                filterRules: parsedFilterRules.length > 0 ? parsedFilterRules : undefined,
              }
              const nextRun =
                taskInfo.run.mode === 'time'
                  ? {
                      ...taskInfo.run,
                      time: {
                        ...taskInfo.run.time,
                        intervalDays: timeMultiplier.multiplicand * (timeMultiplier.value || 1),
                      },
                    }
                  : taskInfo.run.mode === 'interval'
                    ? {
                        ...taskInfo.run,
                        interval: timeMultiplier.multiplicand * (timeMultiplier.value || 1),
                      }
                    : { ...taskInfo.run, time: { ...taskInfo.run.time } }
              const taskToSave: TaskListItem = {
                ...taskInfo,
                run: nextRun,
                parameters: nextParameters,
              }
              if (
                (!isEditMode &&
                  nmConfig.task &&
                  nmConfig.task.findIndex(item => item.name === taskToSave.name) !== -1) ||
                !taskToSave.name
              ) {
                Notification.error({
                  title: t('error'),
                  content: t('the_task_name_is_illegal'),
                })
              } else if (
                !taskToSave.source.storageName ||
                !taskToSave.source.path ||
                (taskToSave.taskType !== 'delete' &&
                  (!taskToSave.target.storageName || !taskToSave.target.path))
              ) {
                Notification.error({
                  title: t('error'),
                  content: t('the_path_is_illegal'),
                })
              } else if (
                taskToSave.taskType !== 'delete' &&
                taskToSave.source.path === taskToSave.target.path &&
                taskToSave.source.storageName === taskToSave.target.storageName
              ) {
                Notification.error({
                  title: t('error'),
                  content: t('same_source_and_target'),
                })
              } else {
                if (await saveTask(taskToSave)) {
                  Notification.success({
                    title: t('success'),
                    content: t('task_added_successfully'),
                  })
                  navigate('/task/')
                }
              }
            }}
          >
            {!isEditMode ? t('add') : t('save')}
          </Button>
        </Space>
      </div>
    </div>
  )
}

export { AddTask_page }
