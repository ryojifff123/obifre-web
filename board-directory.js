'use strict';

const BoardDirectory = {
  record(kind, key) {
    return data.directory?.[kind]?.find(record =>
      record.active && (kind === 'groups' ? record.id : record.name) === key);
  },
  available(kind, name, current = null) {
    return !data.directory?.[kind]?.some(record =>
      record !== current && (record.name === name || record.aliases.includes(name)));
  },
  add(kind, name, id = crypto.randomUUID()) {
    data.directory[kind].push({id, name, active: true, aliases: []});
  },
  rename(record, name) {
    record.aliases = [...new Set([...record.aliases, record.name])];
    record.name = name;
  },
  remove(kind, key) {
    const record = this.record(kind, key);
    if (record) record.active = false;
  },
  renameMember(oldName, name) {
    const record = this.record('members', oldName);
    if (!record || !this.available('members', name, record) || data.members.includes(name)) return false;
    this.rename(record, name);
    data.members[data.members.indexOf(oldName)] = name;
    for (const item of [...data.tasks, ...(data.deadlineTasks || [])]) {
      if (item.member === oldName) item.member = name;
      this.renameKey(item.memberDone, oldName, name);
    }
    for (const items of [data.reflections, data.sharedAnnouncements, data.mtgTopics]) {
      for (const item of items || []) if (item.author === oldName) item.author = name;
    }
    this.renameKey(data.memberGroups, oldName, name);
    return true;
  },
  renameKey(object, before, after) {
    if (!object || !Object.prototype.hasOwnProperty.call(object, before)) return;
    Object.defineProperty(object, after, {value: object[before], enumerable: true, writable: true, configurable: true});
    delete object[before];
  },
};
