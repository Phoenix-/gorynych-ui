const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

// A deliberately small DOM model tests the prototype's state transitions, not layout.
let activeElement;
class Element {
  constructor(tag = 'div') {
    this.tag = tag;
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.parts = {};
    this.attributes = {};
    this.scrollTop = 0;
    this.classList = { contains: () => false, toggle: () => {} };
  }
  set innerHTML(value) {
    this.html = value;
    this.children = [];
    this.parts = {};
  }
  get innerHTML() { return this.html || ''; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key]; }
  append(...children) { this.children.push(...children); }
  insertAdjacentHTML(_position, html) {
    this.html = (this.html || '') + html;
    if (html.includes('<details')) this.parts.details = new Element('details');
    if (html.includes('class="reconcile')) this.parts['.reconcile'] = new Element('button');
  }
  querySelector(selector) {
    if (selector === 'details' || selector === '.reconcile') return this.parts[selector] || null;
    return this.parts[selector] ||= new Element();
  }
  querySelectorAll(selector) {
    const descendants = this.children.flatMap(child => [child, ...child.querySelectorAll(selector)]);
    if (selector === '.content[data-session]') return descendants.filter(el => el.className === 'content' && el.dataset.session);
    return [];
  }
  focus() { activeElement = this; }
}
const elements = {};
const document = {
  querySelector(selector) {
    const match = selector.match(/^\[data-(id|tab)="([^"]+)"\]$/);
    if (match) {
      const roots = Object.values(elements);
      function find(el) {
        if (el.dataset[match[1]] === match[2]) return el;
        for (const child of el.children) {
          const found = find(child);
          if (found) return found;
        }
      }
      return roots.map(find).find(Boolean) || null;
    }
    return elements[selector] ||= new Element();
  },
  querySelectorAll: () => [],
  createElement: tag => new Element(tag)
};

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const tests = `
assert.equal(groups.length, 1);
assert.equal(get('grand').parent, 'child');
open('child');
assert.equal(get('child').unread, false);
open('child');
assert.equal(groups[0].tabs.filter(id => id === 'child').length, 1);
open('child', true);
assert.equal(groups.length, 2);
assert.equal(focusedGroup, 1);
assert.equal(groups[1].active, 'child');
assert.ok(document.querySelector('[data-id="child"]'));
let childBody = editors.querySelectorAll('.content[data-session]').find(el => el.dataset.session === 'child');
childBody.scrollTop = 123;
childBody.querySelector('details').open = true;
open('root');
assert.equal(focusedGroup, 0);
childBody = editors.querySelectorAll('.content[data-session]').find(el => el.dataset.session === 'child');
assert.equal(childBody.scrollTop, 123);
assert.equal(childBody.querySelector('details').open, true);
open('child');
assert.equal(focusedGroup, 1);
assert.equal(groups[0].active, 'root');
assert.equal(groups[1].active, 'child');
close(1, 'child');
assert.equal(groups.length, 1);
assert.equal(selected, 'root');
assert.equal(activeElement.dataset.id, 'root');
assert.ok(get('child'));
toggle('root');
assert.equal(visible(get('grand')), false);
toggle('root');
assert.equal(visible(get('grand')), true);
toggle('root');
open('grand');
assert.equal(visible(get('grand')), true);
const rootRow = document.querySelector('[data-id="root"]');
rootRow.onclick({ target: { classList: { contains: () => false } } });
assert.equal(activeElement.dataset.id, 'root');
document.querySelector('#connection').onclick();
assert.equal(connected, false);
assert.equal(continuity, false);
document.querySelector('#connection').onclick();
assert.equal(connected, true);
assert.equal(continuity, false);
assert.match(document.querySelector('#footer').textContent, /unverified/);
const noticeBody = editors.querySelectorAll('.content[data-session]')[0];
noticeBody.querySelector('.reconcile').onclick();
assert.equal(continuity, true);
assert.equal(activeElement, document.querySelector('#connection'));
assert.equal(get('orphan').parent, 'unavailable');
console.log('Synthetic state interaction checks passed');
`;
vm.runInNewContext(script + tests, { document, console, assert, Set, Map, get activeElement() { return activeElement; } });
