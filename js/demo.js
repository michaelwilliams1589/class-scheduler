/* Synthetic demo data. Every course, name, ID and number below is made up. */
(function (root) {
  'use strict';
  var H = root.Core.HEADERS;
  // [subject, number, title, crn, campus, scheduleDesc, method, enroll, pre-scheduled meeting or null]
  var COURSES = [
    ['DEMO', '1013', 'Intro to Widgets', '90001', 'OSUIT-Okmulgee', 'Lecture', 'Traditional', 24, { d: 'MWF', b: '0845', e: '0955', bld: 'DEMO', room: '101', i: 0 }],
    ['DEMO', '1023', 'Widget Lab', '90002', 'OSUIT-Okmulgee', 'Combined lecture and lab', 'Traditional', 12, { d: 'TR', b: '0925', e: '1135', bld: 'DEMO', room: 'LAB 2', i: 1 }],
    ['DEMO', '1113', 'Circuits for Beginners', '90003', 'OSUIT-Okmulgee', 'Combined lecture and lab', 'Traditional', 12, null],
    ['DEMO', '1213', 'Applied Gizmos', '90004', 'OSUIT-Okmulgee', 'Lecture', 'Traditional', 20, { d: 'MWF', b: '0845', e: '0955', bld: 'DEMO', room: '101', i: 1, title: 'conflict' }],
    ['DEMO', '1313', 'Control Systems Sampler', '90005', 'OSUIT-Okmulgee', 'Lecture', 'Traditional', 18, null],
    ['DEMO', '2013', 'Sample Programming', '90006', 'OSUIT-Okmulgee', 'Combined lecture and lab', 'Blended', 12, null],
    ['DEMO', '2113', 'Evening Fundamentals', '90007', 'OSUIT-Okmulgee', 'Combined lecture and lab', 'Traditional', 15, null],
    ['DEMO', '2213', 'Project Planning Basics', '90008', 'OSUIT-Okmulgee', 'Lecture', 'Traditional', 25, null],
    ['DEMO', '2313', 'Sensors Sampler', '90009', 'OSUIT-Tulsa', 'Lecture', 'Blended', 10, null],
    ['DEMO', '2413', 'Industrial Demo Skills', '90010', 'OSUIT-Tulsa', 'Combined lecture and lab', 'Traditional', 10, null],
    ['DEMO', '2513', 'Capstone Practice', '90011', 'OSUIT-Okmulgee', 'Lecture', 'Traditional', 14, null],
    ['DEMO', '2910', 'Demo Internship', '90012', 'OSUIT-Okmulgee', 'Internship', 'Other', 3, null]
  ];
  var INSTRUCTORS = [
    { id: 'A00000001', first: 'Pat', last: 'Example' },
    { id: 'A00000002', first: 'Sam', last: 'Sample' }
  ];
  root.DemoData = {
    build: function () {
      var aoa = [H.slice()];
      COURSES.forEach(function (c) {
        var line = H.map(function () { return ''; });
        function put(h, v) { line[H.indexOf(h)] = v; }
        put('COLLEGE', 'EC'); put('ACADEMIC_PERIOD', '209999');
        put('COURSE_REFERENCE_NUMBER', c[3]); put('SUBJECT', c[0]); put('COURSE_NUMBER', c[1]); put('TITLE_SHORT_DESC', c[2]);
        put('STATUS_DESC', 'Active'); put('CAMPUS_DESC', c[4]); put('SCHEDULE_DESC', c[5]); put('INSTRUCTION_METHOD_DESC', c[6]);
        put('SUB_ACADEMIC_PERIOD', '1'); put('SUB_ACADEMIC_PERIOD_DESC', 'Full Term'); put('MAXIMUM_ENROLLMENT', c[7]);
        put(H[31], ' '); put(H[32], ' '); put(H[33], ' ');
        var m = c[8];
        if (m) {
          put('MEETING_TYPE', 'CLAS'); put('START_DATE', '01/11/2027'); put('END_DATE', '05/07/2027');
          m.d.split('').forEach(function (d) { put(d, d); });
          put('BEGIN_TIME', m.b); put('END_TIME', m.e); put('BUILDING', m.bld); put('ROOM', m.room);
          var ins = INSTRUCTORS[m.i];
          put('PRIMARY_INSTRUCTOR_ID', ins.id); put('PRIMARY_INSTRUCTOR_FIRST_NAME', ins.first); put('PRIMARY_INSTRUCTOR_LAST_NAME', ins.last);
          put('PERCENTAGE_OF_RESPONSIBILITY', 100);
        }
        aoa.push(line);
      });
      return aoa;
    }
  };
})(window);
